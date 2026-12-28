#include "features_250.h"
#ifdef NL_INFERENCE
#include "weights.h"
#endif

#if defined(_WIN32)
#define NL_API extern "C" __declspec(dllexport)
#else
#define NL_API extern "C"
#endif

using namespace nl_m1;
NL_API int m1_size(){ return static_cast<int>(sizeof(Features)); }
NL_API int m1_features(){ return kFeatures; }
NL_API int m1_extract(const float* x, int n, int hz, const char* const* channels,
                    const char* unit, int bad_contact, int gap, float* out) {
    Features state;
    if(!state.init(hz,channels,unit)) return CONFIGURATION;
    if (!x || n<0 || n>kSamples) return MISSING_DATA;
    for(int i=0;i<n;i++) {
        const int code=state.push(x+kChan*i,i+(i==gap?1:0),i!=bad_contact);
        if(code<0) return code;
    }
    if(n<kSamples) return WARMUP;
    return state.finish(out)?COMPLETE:MISSING_DATA;
}
#ifdef NL_INFERENCE
NL_API float m1_score(const float* data) {return research_logit(data);}
NL_API int m1_weights(){return kWeightBytes;}
#endif
