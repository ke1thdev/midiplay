(function(root){
"use strict";
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const clock=s=>{s=Math.max(0,Math.floor(s||0));return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")};
function lowerBound(a,t,key){let l=0,r=a.length;while(l<r){const m=(l+r)>>>1;if(a[m][key]<t)l=m+1;else r=m}return l}
function decode(bytes){
  let s=new TextDecoder("utf-8").decode(bytes);
  if(s.includes("\uFFFD"))s=new TextDecoder("windows-1252").decode(bytes);
  return s.replace(/\0/g,"");
}
function parseMidi(buffer){
  const b=new Uint8Array(buffer), v=new DataView(buffer);
  let p=0,order=0;
  const need=n=>{if(n<0||p+n>b.length)throw Error("This MIDI file is incomplete.")};
  const u8=()=>{need(1);return b[p++]};
  const u16=()=>{need(2);const x=v.getUint16(p);p+=2;return x};
  const u32=()=>{need(4);const x=v.getUint32(p);p+=4;return x};
  const tag=()=>{need(4);return String.fromCharCode(...b.subarray(p,p+=4))};
  const variable=()=>{let n=0;for(let i=0;i<4;i++){const x=u8();n=n*128+(x&127);if(x<128)return n}throw Error("Invalid MIDI timing data.")};
  if(tag()!=="MThd")throw Error("This file is not a standard MIDI file.");
  const h=u32();if(h<6)throw Error("Invalid MIDI header.");
  const headerEnd=p+h,format=u16(),tracks=u16(),division=u16();
  if(format>1)throw Error("This player supports MIDI formats 0 and 1.");
  if(!tracks||!division)throw Error("Invalid MIDI header.");
  p=headerEnd;need(0);
  const events=[], tempos=[], lyric5=[], lyric1=[];
  let lastTick=0;
  for(let tr=0;tr<tracks;tr++){
    if(tag()!=="MTrk")throw Error("A MIDI track is missing.");
    const len=u32(),end=p+len;need(len);
    let tick=0,run=0;
    while(p<end){
      tick+=variable();
      let status=u8();
      if(status<128){if(!run)throw Error("Invalid MIDI event data.");p--;status=run}
      else if(status<240)run=status;
      if(status===255){
        const type=u8(),size=variable();need(size);
        const data=b.subarray(p,p+size);p+=size;
        if(type===81&&size===3){const us=(data[0]<<16)|(data[1]<<8)|data[2];if(us)tempos.push({tick,us,order:order++})}
        if(type===5||type===1){
          const text=decode(data);
          if(text&&!text.trim().startsWith("@"))(type===5?lyric5:lyric1).push({tick,text,order:order++});
        }
      }else if(status===240||status===247){
        const size=variable();need(size);p+=size;run=0;
      }else if(status>=128&&status<240){
        const kind=status>>4,ch=status&15, a=u8(),d=(kind===12||kind===13)?0:u8();
        if(a>127||d>127)throw Error("Invalid MIDI channel event.");
        if(kind===8||kind===9||kind===11||kind===12)events.push({tick,kind,ch,a,d,order:order++});
      }else throw Error("Unsupported MIDI event.");
      if(p>end)throw Error("Invalid MIDI track length.");
    }
    p=end;lastTick=Math.max(lastTick,tick);
  }
  tempos.sort((a,b)=>a.tick-b.tick||a.order-b.order);
  let tickSeconds;
  if(division&32768){
    const rate=256-(division>>8),fps=rate===29?29.97:rate,tpf=division&255;
    if(!fps||!tpf)throw Error("Invalid MIDI time division.");
    tickSeconds=t=>t/(fps*tpf);
  }else{
    const map=[{tick:0,sec:0,us:500000}];
    for(const x of tempos){
      const prev=map[map.length-1],sec=prev.sec+(x.tick-prev.tick)*prev.us/(division*1e6);
      if(x.tick===prev.tick)map[map.length-1]={tick:x.tick,sec,us:x.us};
      else map.push({tick:x.tick,sec,us:x.us});
    }
    tickSeconds=t=>{let l=0,r=map.length;while(l+1<r){let m=(l+r)>>>1;if(map[m].tick<=t)l=m;else r=m}const z=map[l];return z.sec+(t-z.tick)*z.us/(division*1e6)};
  }
  events.sort((a,b)=>a.tick-b.tick||a.order-b.order);
  const channels=Array.from({length:16},()=>({program:0,volume:100,expression:127,pan:64,pedal:false,held:[]}));
  const active=Array.from({length:16},()=>Array.from({length:128},()=>[])),notes=[];
  function finish(n,t){n.end=Math.max(n.start+.025,t);notes.push(n)}
  for(const e of events){
    const c=channels[e.ch],t=tickSeconds(e.tick);
    if(e.kind===12)c.program=e.a;
    else if(e.kind===11){
      if(e.a===7)c.volume=e.d;
      else if(e.a===11)c.expression=e.d;
      else if(e.a===10)c.pan=e.d;
      else if(e.a===64){c.pedal=e.d>=64;if(!c.pedal){for(const n of c.held)finish(n,t);c.held=[]}}
      else if(e.a===120||e.a===123){
        for(const q of active[e.ch])while(q.length)finish(q.shift(),t);
        for(const n of c.held)finish(n,t);c.held=[];
      }
    }else if(e.kind===9&&e.d>0){
      active[e.ch][e.a].push({start:t,pitch:e.a,velocity:e.d,ch:e.ch,program:c.program,volume:c.volume*c.expression/(127*127),pan:(c.pan-64)/64});
    }else{
      const q=active[e.ch][e.a];if(q.length){const n=q.shift();if(c.pedal)c.held.push(n);else finish(n,t)}
    }
  }
  const endSec=tickSeconds(lastTick);
  for(let ch=0;ch<16;ch++){
    for(const q of active[ch])while(q.length)finish(q.shift(),endSec+.15);
    for(const n of channels[ch].held)finish(n,endSec+.15);
  }
  notes.sort((a,b)=>a.start-b.start);
  const lyrics=(lyric5.length?lyric5:lyric1).sort((a,b)=>a.tick-b.tick||a.order-b.order)
    .map(x=>({time:tickSeconds(x.tick),text:x.text}));
  if(!notes.length)throw Error("This MIDI file has no playable notes.");
  const duration=Math.max(endSec,notes.reduce((m,n)=>Math.max(m,n.end),0),lyrics.length?lyrics[lyrics.length-1].time:0);
  return {notes,lyrics,duration,tracks,format};
}


root.MidiPlayerMidi={parseMidi,clamp,clock,lowerBound};
})(globalThis);
