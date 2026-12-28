#pragma once
// EEG-only feature extractor for host research. No alert path, no device controller.
// One independent 40 s view. Restart after a gap, a technical fault or a complete view.
#include <math.h>
#include <stdint.h>
#include <string.h>
#include "filters_250.h"

namespace nl_m1 {
static constexpr int kRate=250, kChan=8, kBands=8, kFrame=500, kBlocks=20;
static constexpr int kSamples=kFrame*kBlocks, kPerBand=20;
static constexpr int kFeatures=kBands*kPerBand*3;

enum Status : int {
    WARMUP=0, COMPLETE=1, CONFIGURATION=-1, MISSING_DATA=-2,
    CONTACT=-3, CONSTANT=-4, DUPLICATE=-5, ALREADY_COMPLETE=-6
};

struct Biquad {
    float s1, s2;
    float step(float u, const float* c) {
        const float v=c[0]*u+s1;
        s1=c[1]*u-c[3]*v+s2;
        s2=c[2]*u-c[4]*v;
        return v;
    }
};

inline float norm_corr(float z, float v, float w) {
    const float r=z/sqrtf(fmaxf(v*w,1.e-8f));
    return fminf(1.f,fmaxf(-1.f,r));
}

inline void order(float* v,int n) {
    for (int i=1;i<n;i++) {
        float t=v[i];
        int j=i;
        while(j>0 && v[j-1]>t) {v[j]=v[j-1]; --j;}
        v[j]=t;
    }
}

struct Features {
    Biquad stop[kChan];
    Biquad filt[kBands][kChan][2];
    float energy[kBands][kChan], pairs[kBands][4], same[kBands][4][2];
    float blocks[kBlocks][kBands*kPerBand];
    float first[kChan], last[kChan], low[kChan], high[kChan];
    uint16_t stuck[kChan];
    uint32_t different;
    int count;
    int status;

    bool init(int hz, const char* const* names, const char* unit) {
        memset(this,0,sizeof(*this));
        static const char* const req[kChan]={"FP1","FP2","F7","F8","T5","T6","O1","O2"};
        status=CONFIGURATION;
        if (!names || hz!=kRate || !unit || strcmp(unit,"uV")) return false;
        for (int i=0;i<kChan;i++) {
            if (!names[i] || strcmp(names[i],req[i])) return false;
        }
        status=WARMUP;
        return true;
    }

    int push(const float* x, int sample_index, bool contact_ok) {
        if (status<0) return status;
        if (count>=kSamples) return ALREADY_COMPLETE;
        if (!x || count!=sample_index) return status=MISSING_DATA;
        if (!contact_ok) return status=CONTACT;
        float y[kChan], avg=0.f;
        for(int j=0;j<kChan;j++) {
            if (!isfinite(x[j]) || fabsf(x[j])>1.e6f) return status=MISSING_DATA;
            if(count==0) {first[j]=low[j]=high[j]=x[j];}
            if(count>0 && x[j]==last[j]) {++stuck[j];} else {stuck[j]=1;}
            if(stuck[j]>=kRate) return status=CONSTANT;
            low[j]=fminf(low[j],x[j]);
            high[j]=fmaxf(high[j],x[j]);
            last[j]=x[j];
            if (different!=0x0fffffffU) {
                for(int k=0;k<j;k++)
                    if(x[j]!=x[k]) different|=1U<<(j*(j-1)/2+k);
            }
            y[j]=x[j]-first[j];
            avg+=y[j]*.125f;
        }
        for (int j=0;j<kChan;j++) y[j]=stop[j].step(y[j]-avg,kNotch);
        for (int b=0;b<kBands;b++) {
            float v[kChan];
            for (int j=0;j<kChan;j++) {
                const float t=filt[b][j][0].step(y[j],kFilters[b][0]);
                v[j]=filt[b][j][1].step(t,kFilters[b][1]);
                energy[b][j]+=v[j]*v[j];
            }
            for (int j=0;j<4;j++) pairs[b][j]+=v[2*j]*v[2*j+1];
            for(int lr=0;lr<2;lr++) {
                same[b][0][lr]+=v[lr]*v[2+lr];
                same[b][1][lr]+=v[2+lr]*v[6+lr];
                same[b][2][lr]+=v[4+lr]*v[2+lr];
                same[b][3][lr]+=v[4+lr]*v[6+lr];
            }
        }
        ++count;
        if(count%kFrame==0) end_frame(count/kFrame-1);
        if(count==kSamples) {
            if(different!=0x0fffffffU) return status=DUPLICATE;
            for(int c=0;c<kChan;c++) if(high[c]-low[c]<1.f) return status=CONSTANT;
            return status=COMPLETE;
        }
        return WARMUP;
    }

    void end_frame(int pos) {
        float total[kChan]={};
        for(int b=0;b<kBands;b++) for(int ch=0;ch<kChan;ch++) total[ch]+=energy[b][ch];
        static const int a[4]={0,2,4,4};
        static const int c[4]={2,6,2,6};
        for(int b=0;b<kBands;b++) {
            const float* en=energy[b];
            float* f=blocks[pos]+b*kPerBand;
            for(int j=0;j<4;j++) {
                const int k=j*2;
                const float u=logf(en[k]/kFrame+.001f), v=logf(en[k+1]/kFrame+.001f);
                f[j]=(u+v)*.5f;
                f[4+j]=fabsf(u-v);
                f[8+j]=norm_corr(pairs[b][j],en[k],en[k+1]);
                f[12+j]=.5f*(norm_corr(same[b][j][0],en[a[j]],en[c[j]])+
                               norm_corr(same[b][j][1],en[a[j]+1],en[c[j]+1]));
                f[16+j]=f[j]-.5f*(logf(total[k]/kFrame+.001f)+logf(total[k+1]/kFrame+.001f));
            }
        }
        memset(energy,0,sizeof(energy));
        memset(pairs,0,sizeof(pairs));
        memset(same,0,sizeof(same));
    }

    bool finish(float* out) const {
        if (!out || count!=kSamples || status!=COMPLETE) return false;
        for(int i=0;i<kBands*kPerBand;i++) {
            float v[kBlocks], d[kBlocks-1];
            for (int j=0;j<kBlocks;j++) {
                v[j]=blocks[j][i];
                if (j) d[j-1]=fabsf(v[j]-v[j-1]);
            }
            order(v,kBlocks);
            order(d,kBlocks-1);
            out[i]=.5f*(v[9]+v[10]);
            out[i+kBands*kPerBand]=.5f*(v[14]+v[15]-v[4]-v[5]);
            out[i+2*kBands*kPerBand]=d[9];
            if (!isfinite(out[i]) || !isfinite(out[i+kBands*kPerBand]) ||
                !isfinite(out[i+2*kBands*kPerBand])) return false;
        }
        return true;
    }
};
} // namespace nl_m1
