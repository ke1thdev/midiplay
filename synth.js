(function(root){
"use strict";
let context=null,master=null,noise=null;
const voices=new Set();
function initAudio(volume){
  if(context)return;
  const Audio=window.AudioContext||window.webkitAudioContext;
  if(!Audio)throw Error("Your browser does not support audio playback.");
  context=new Audio();
  master=context.createGain();master.gain.value=volume;
  const comp=context.createDynamicsCompressor();
  comp.threshold.value=-18;comp.knee.value=20;comp.ratio.value=4;
  master.connect(comp);comp.connect(context.destination);
  noise=context.createBuffer(1,context.sampleRate,context.sampleRate);
  const samples=noise.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
}
function preset(program){
  const family=program>>3;
  if(family===0||family===1)return {waves:[["sine",1,1],["sine",2,.35],["sine",3,.12]],attack:.008,decay:.34,sustain:.12,release:.13,cut:6500};
  if(family===2)return {waves:[["sine",1,.8],["sine",2,.4],["sine",3,.23]],attack:.012,decay:.08,sustain:.82,release:.08,cut:6000};
  if(family===3)return {waves:[["triangle",1,1],["sine",2,.35],["sine",3,.16]],attack:.006,decay:.23,sustain:.13,release:.12,cut:4500};
  if(family===4)return {waves:[["triangle",1,1],["sine",2,.26]],attack:.009,decay:.21,sustain:.34,release:.10,cut:2200};
  if(family===5||family===6)return {waves:[["sawtooth",1,.55],["triangle",1, .45]],attack:.045,decay:.12,sustain:.72,release:.18,cut:2600};
  if(family===7)return {waves:[["sawtooth",1,.65],["sine",2,.15]],attack:.025,decay:.1,sustain:.7,release:.11,cut:3400};
  if(family===8||family===9)return {waves:[["sine",1,1],["triangle",2,.21]],attack:.035,decay:.10,sustain:.72,release:.12,cut:4200};
  return {waves:[["triangle",1,.8],["sawtooth",1,.24]],attack:.025,decay:.15,sustain:.6,release:.17,cut:3300};
}
function makeVoice(note,when,duration){
  if(!context||!master||duration<=0)return;
  const c=context, gain=c.createGain(), filter=c.createBiquadFilter();
  const pan=c.createStereoPanner?c.createStereoPanner():null;
  if(pan){pan.pan.value=Math.max(-1,Math.min(1,note.pan));gain.connect(filter);filter.connect(pan);pan.connect(master)}
  else {gain.connect(filter);filter.connect(master)}
  const sources=[], nodes=[gain,filter];if(pan)nodes.push(pan);
  const freq=440*Math.pow(2,(note.pitch-69)/12);
  const level=Math.max(.0002,.105*(note.velocity/127)**1.4*note.volume);
  let release=.1,stopAt;
  function osc(type,f,amount){
    const o=c.createOscillator(),g=c.createGain();
    o.type=type;o.frequency.setValueAtTime(Math.min(f,c.sampleRate*.45),when);
    g.gain.value=amount;o.connect(g);g.connect(gain);sources.push(o);nodes.push(g);return o;
  }
  if(note.ch===9){
    const p=note.pitch, kick=p===35||p===36, cym=p>=42&&p<=57&&![45,47,48,50].includes(p);
    filter.type=kick?"lowpass":cym?"highpass":"bandpass";
    filter.frequency.value=kick?700:cym?5500:1800;filter.Q.value=kick?.7:.8;
    const length=kick?.15:cym?.12:.14;
    const end=when+Math.min(length,Math.max(.035,duration));
    gain.gain.setValueAtTime(.0001,when);
    gain.gain.exponentialRampToValueAtTime(Math.max(.0002,level*1.6),when+.004);
    gain.gain.exponentialRampToValueAtTime(.0001,end+.025);
    if(kick){
      const o=osc("sine",140,1);o.frequency.setValueAtTime(140,when);o.frequency.exponentialRampToValueAtTime(45,when+.10);
    }else{
      const n=c.createBufferSource();n.buffer=noise;n.loop=true;n.connect(gain);sources.push(n);
      if(!cym)osc("triangle",p<45?140:220,.32);
    }
    stopAt=end+.04;
  }else{
    const pr=preset(note.program),dur=Math.max(.025,duration);
    release=pr.release;
    filter.type="lowpass";filter.frequency.value=Math.min(pr.cut,c.sampleRate*.45);filter.Q.value=.65;
    for(const w of pr.waves)osc(w[0],freq*w[1],w[2]);
    const attack=Math.min(pr.attack,dur*.38),decay=Math.min(pr.decay,dur*.78);
    const peak=Math.max(.0002,level),steady=Math.max(.0002,peak*pr.sustain);
    gain.gain.setValueAtTime(.0001,when);
    gain.gain.exponentialRampToValueAtTime(peak,when+attack);
    gain.gain.exponentialRampToValueAtTime(steady,when+Math.max(attack+.001,decay));
    gain.gain.setValueAtTime(steady,when+dur);
    gain.gain.exponentialRampToValueAtTime(.0001,when+dur+release);
    stopAt=when+dur+release+.015;
  }
  const voice={gain,sources,nodes};voices.add(voice);
  let remaining=sources.length;
  for(const source of sources){
    source.onended=()=>{
      if(--remaining===0){for(const n of nodes)try{n.disconnect()}catch(_){} voices.delete(voice)}
    };
    source.start(when);source.stop(stopAt);
  }
}
function stopVoices(){
  if(!context)return;
  const now=context.currentTime;
  for(const voice of voices){
    try{voice.gain.gain.cancelScheduledValues(now);voice.gain.gain.setTargetAtTime(.0001,now,.008)}catch(_){}
    for(const source of voice.sources)try{source.stop(now+.025)}catch(_){}
  }
}

root.MidiPlayerSynth={
  async resume(volume){initAudio(volume);await context.resume()},
  get currentTime(){return context?context.currentTime:0},
  playNote:makeVoice,stop:stopVoices,
  setVolume(value){if(master&&context)master.gain.setTargetAtTime(value,context.currentTime,.015)}
};
})(globalThis);
