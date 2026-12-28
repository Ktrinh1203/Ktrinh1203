"""M62-B original-policy offline replay. One frozen outer fold, no refitting."""
import ctypes as ct
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import scipy.signal as dsp
import torch
import xgboost
from . import (m47_core,m7_event,m18_robust_net,m48_model,m49_model,m51_train,
               m48_data,m49_features,m50_features,m50_local_net,m50_policy,
               m58_local,m58_policy,m6010_train,m6016_policy,m6018_policy,
               features62,nets62,policy62,m609_features,m6014_features,m609_train,
               m6014_reference,m18_features,m11_data,m5_spectrum,edge_fit)

MONTAGE=('FP1','FP2','F7','F8','T5','T6','O1','O2')
FP=ct.POINTER(ct.c_float)
def verify(root,fold):
    manifest=json.loads((root/'manifest.json').read_text())
    binary='native_features.dll' if sys.platform=='win32' else 'native_features.so'
    native=Path(__file__).resolve().parent/'native'/binary
    embedded=sys.platform=='linux' and native.is_file()
    for name in ([] if embedded else [binary])+[str(fold)+'/'+n for n in ('weights.pt','config.json','reference.npy','D.ubj','dynamic.ubj')]:
        if hashlib.sha256((root/name).read_bytes()).hexdigest()!=manifest[name]:
            raise ValueError('Bundle integrity error '+name)
    return native if embedded else root/binary

@torch.inference_mode()
def features(raw,native):
    if raw.ndim!=2 or raw.shape[1]!=8 or not np.isfinite(raw).all():
        raise ValueError('Expected finite EEG samples x 8 in microvolts')
    n=len(raw)//1250*5
    b=n//40
    if b<3:raise ValueError('At least 120 s required')
    raw=np.ascontiguousarray(raw[:n*250],dtype='f4')
    x=raw.T.copy()
    h=(dsp.firwin(2001,1/125)*64).astype('f4')
    y=dsp.upfirdn(h,x-x[:,:1],up=64,down=125,axis=-1)[:,:n*128]
    sig=dsp.sosfilt(dsp.butter(4,[.5,45],fs=128,btype='bandpass',output='sos'),y,axis=-1).astype('f4')
    sec=torch.tensor(np.clip(sig,-3000,3000).astype('f2').reshape(8,n,128).transpose(1,0,2)).float()
    w=sec[:b*40].reshape(b,8,5,8,128).transpose(2,3).reshape(b,8,8,640).contiguous()
    s=m50_features.describe(sec,(torch.arange(n)-1).clamp_min(0)).half().float()
    g=features62.describe(s[:b*40].reshape(b,40,320))
    morph=m49_features.extract(w,torch.hann_window(256))
    ver=m48_data.verifier_features(w)
    z=w.transpose(1,2).contiguous()
    taps=torch.tensor(dsp.windows.dpss(512,2.,3).astype('f4'))
    short=m6014_features.short(z,taps).half().float()
    dyn=m609_features.freq(z,taps)[0].half().float()
    v9=np.zeros((b,678),'f4')
    v17=np.zeros((b,8,96),'f4')
    sp=np.zeros((b,576),'f4')
    names=(ct.c_char_p*8)(*[k.encode() for k in MONTAGE])
    blocks=raw[:b*10000].reshape(b,10000,8)
    vec=np.full((b,480),np.nan,'f4')
    codes=[native(x.ctypes.data_as(FP),10000,250,names,b'uV',-1,-1,o.ctypes.data_as(FP)) for x,o in zip(blocks,vec)]
    valid=np.array(codes)==1
    if valid.any():
        a=np.ascontiguousarray(blocks[valid].transpose(0,2,1))
        v9[valid]=np.column_stack([edge_fit.gain_center(vec[valid]),m5_spectrum.describe(a)])
        v17[valid]=m11_data.describe(a.reshape(-1,8,8,1250).transpose(0,2,1,3).reshape(-1,8,1250)).reshape(-1,8,96)
        sp[valid]=m18_features.extract(torch.as_tensor(a))[:,:576].numpy()
    return dict(s=s,g=g,morph=morph,ver=ver,short=short,dyn=dyn,w=w,codes=codes,
                v9=torch.tensor(v9),v17=torch.tensor(v17),sp=torch.tensor(sp))

def model(kind,state):
    if kind=='legacy_TA':
        net=m49_model.Confirm('local')
        net.view=m51_train.Ordered()
    elif kind in ('dynamic','D'):net=m609_train.Temporal(state['inp.0.weight'].shape[1])
    elif kind in ('legacy_B','legacy_X','legacy_P'):net=m48_model.Screen(False)
    elif kind=='legacy_SA':net=m49_model.Confirm('spectrum')
    elif kind in ('local_L1','local_L2'):net=m50_local_net.Local(kind[-2:])
    elif kind in ('local_H','local_B'):net=m6010_train.Model(kind[-1])
    else:net={'quality':m7_event.Wave,'G':nets62.Global,'R':nets62.Recheck,'local_mix':m58_local.Verify}[kind]()
    net.load_state_dict(state,strict=True)
    return net.eval()

def norm(x,pair):
    return x if pair is None else ((x-pair[0])*pair[1]).clamp(-5,5)
def avg(seq):return np.mean([x.numpy() for x in seq],axis=0,dtype='f8')

class Fold:
    def __init__(self,root,k=0):
        root=Path(root).resolve()
        if k not in range(5):raise ValueError('Invalid fold')
        self.native=ct.CDLL(str(verify(root,k))).m1_extract
        self.native.argtypes=[FP,ct.c_int,ct.c_int,ct.POINTER(ct.c_char_p),ct.c_char_p,ct.c_int,ct.c_int,FP]
        folder=root/str(k)
        self.cfg=json.loads((folder/'config.json').read_text())
        assert self.cfg['k']==k
        archive=torch.load(folder/'weights.pt',weights_only=True,map_location='cpu')
        self.nets={a:[(model(a,st),p) for st,p in pairs] for a,pairs in archive.items()}
        self.bank=m6014_reference.Library(torch.tensor(np.load(folder/'reference.npy',allow_pickle=False)).float())
        self.trees={}
        for arm in ('D','dynamic'):
            t=xgboost.Booster()
            t.load_model(str(folder/(arm+'.ubj')))
            t.set_param(dict(nthread=1,device='cpu'))
            self.trees[arm]=t

    def legacy(self,s,g,morph,ver,short,dyn,v9,v17,sp,w=None,wave=None,**_):
        cfg=self.cfg
        b=len(v9)
        c,e=m18_robust_net.spatial(sp)
        v,q=wave if wave is not None else m47_core.wave_summary(self.nets['quality'][0][0],m47_core.waveblocks(w))
        screen=[torch.cat((v9,v),1),v17,c,e,q]
        sa=[v9,torch.cat([v17.mean(1),v17.std(1,unbiased=False)],1),sp,ver]
        ta=[morph,ver[:,612:],s[:b*40,:256].reshape(b,8,5,4,2,32)[...,[1,2,4,18,20,23]].transpose(2,3)]
        scores={}
        for key,data in [('B',screen),('X',screen),('P',screen),('SA',sa),('TA',ta)]:
            seq=[]
            for net,pairs in self.nets['legacy_'+key]:
                feat=[norm(x,pair)[None] for x,pair in zip(data,pairs,strict=True)]
                if key=='TA':feat[-1]=feat[-1].half()
                seq.append(net(*feat)[0][0] if data is screen else net(feat,q[None,:,:1])[0])
            scores[key]=avg(seq)
        weight=cfg['weight']
        scores['old']=(1-weight)*scores['B']+.5*weight*(scores['SA']+scores['TA'])
        d=self.bank.summarize(short,torch.full((b,),-1))[0].half().float()
        for name,x in [('dynamic',dyn),('D',d)]:
            scores[name]=avg(net(((x-mu)/sd).clamp(-5,5)[None])[0] for net,(mu,sd) in self.nets[name])
            scores[name+'_tree']=self.trees[name].inplace_predict(m609_train.bag(x.numpy()),predict_type='margin').astype('f8')
        z={key:np.clip((scores[key]-mu)/sd,-4,4) for key,(mu,sd) in cfg['scales'].items()}
        mix=.5*z['old']+.25*(z['X']+z['P'])
        for name in ('dynamic','D'):mix=.6*mix+.2*(z[name]+z[name+'_tree'])
        return mix,scores

    def local(self,s):
        n=len(s)
        cfg=self.cfg
        signal=m50_local_net.signal
        j=torch.arange(-31,n)
        h=s[j.clamp_min(0)][None]
        m=(j>=0)[None]
        raw=m50_policy.local_scores(np.array([[signal(net(norm(h,pair),m))[0,31:].numpy()
                        for net,pair in self.nets['local_'+a]] for a in ['L1','L2']]))['both']
        loc50=m50_policy.starts(m50_policy.local_evidence(raw),cfg['cut50']).astype(int).tolist()
        ids=torch.arange(n)[:,None]+torch.arange(-15,1)
        h=s[ids.clamp_min(0)]
        m=ids>=0
        z=torch.stack([signal(net(norm(h,pair),m)) for net,pair in self.nets['local_mix']]).mean(0).numpy().astype('f8')
        post=m6016_policy.post
        new,old=post(z),post(raw)
        loc81=m58_policy.tick(.5*(new+old)-.15*abs(new-old),cfg['cut81'])
        h=s[None]
        m=torch.ones((1,n),dtype=torch.bool)
        a,b=[post(torch.stack([signal(net(norm(h,pair),m))[0] for net,pair in self.nets['local_'+k]]).mean(0).numpy().astype('f8')) for k in ('H','B')]
        rank=m6018_policy.offers(np.stack([a,b,b]),cfg['rank'])['rankH']
        loc=sorted(set(map(int,loc50+list(loc81)+rank)))
        tt=sorted({t for t0 in loc for t in range(t0,min(t0+5,n)+1)})
        r={}
        if tt:
            x=nets62.raw_r(s.numpy(),[{'off':0,'size':n//5}],[0]*len(tt),tt)
            r=dict(zip(tt,avg(net(norm(x,pair)) for net,pair in self.nets['R'])))
        return loc,r

    @torch.inference_mode()
    def run(self,f):
        mix,scores=self.legacy(**f)
        g=avg(net(norm(f['g'],p)[None])[0] for net,p in self.nets['G'])
        loc,r=self.local(f['s'])
        rec=policy62.combine(dict(G=g,old=mix,loc=loc,R=r),self.cfg['gscale'],'B')
        if not np.isfinite(rec[0]).all() or not np.isfinite(list(r.values())).all():raise ValueError('Nonfinite score')
        found,rings=policy62.decide(rec,self.cfg['config'])
        return dict(fold=self.cfg['k'],found=found,rings=rings,local=loc,global_scores=rec[0].tolist(),
                    high=self.cfg['config']['high'],screen=self.cfg['config']['screen'])

    def replay(self,raw):
        f=features(raw,self.native)
        return dict(self.run(f),native_codes=f['codes'],seconds=len(f['s']))
