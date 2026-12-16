#include <stdint.h>
#include "flite.h"

extern cst_voice *register_cmu_us_slt(const char *);
static cst_voice *english;
static cst_wave *pcm;
static char line[257];

char *input(void) { return line; }
int render(int count, float speed) {
  if (count<1 || count>256 || !(speed>=0.7f && speed<=1.5f)) return -1;
  for(int i=0; i<count; ++i) if (line[i]<32 || line[i]>126) return -2;
  line[count]=0;
  if (!english) {
    flite_init();
    english=register_cmu_us_slt("");
    if (!english) return -3;
  }
  if(pcm) delete_wave(pcm);
  flite_feat_set_float(english->features, "duration_stretch", 1.0f / speed);
  pcm=flite_text_to_wave(line,english);
  if(!pcm || pcm->num_channels!=1 || pcm->sample_rate!=16000 || pcm->num_samples>1920000) return -4;
  return pcm->num_samples;
}
int16_t *samples(void) {return pcm ? pcm->samples : 0;}
