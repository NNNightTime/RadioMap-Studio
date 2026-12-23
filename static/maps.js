"use strict";
// Standalone examples are generated locally, with no benchmark data or weights.
const Maps = (() => {
  const heat = ["#30175e","#413494","#2554c3","#167edd","#01b6ce","#23d2a3","#90df68","#e9e950","#ffac32","#f6552c","#b8193d"];
  const land = ["#253849","#465f70","#718791","#a0aba9","#c7c6b8","#e2dfcd","#fffbed"];
  const urban = ["#edf1f3","#c3d2db","#8fa5b5","#536e86","#2c455e"];
  const error = ["#fcf3dc","#fbd798","#f89454","#c83a48","#731e50","#2e153a"];
  const clamp = (x, max=1) => Math.min(max, Math.max(0,x));
  function rng(seed) {
    return () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  }
  function demo(kind,index) {
    const n=256, rand=rng(7351+index*437), h=new Float32Array(n*n);
    let x=108+Math.round(rand()*37), y=102+Math.round(rand()*42);
    const city=kind==="city";
    if(city) {
      const blocks=[];
      const a=0.28+rand()*0.42, c=Math.cos(a), s=Math.sin(a);
      // Lots on either side of wider avenues, in street-aligned coordinates.
      for(let u=-225;u<225;u+=42) for(let v=-225;v<225;v+=32) {
        if(rand()<.085)continue;
        for(let side=0;side<2;side++){
          let xx=u+2;
          while(xx<u+30){
            const w=6+rand()*12, yy=v+2+side*13;
            if(rand()>.1)blocks.push([xx,yy+rand()*2,Math.min(xx+w,u+36),yy+8+rand()*4,6+rand()*32]);
            xx+=w+1+rand()*2;
          }
        }
      }
      for(let j=0;j<n;j++)for(let i=0;i<n;i++){
        const u=(i-128)*c-(j-128)*s,v=(i-128)*s+(j-128)*c;
        if(Math.abs(u*.42+v-10)<6 || Math.abs(v+45)<4)continue;
        for(const b of blocks)if(u>=b[0]&&u<b[2]&&v>=b[1]&&v<b[3]){h[j*n+i]=b[4];break;}
      }
      // Position the station in the central avenue, clear of nearby roofs.
      x=128; y=Math.round(128+10/(c-.42*s));
      if(y>175){x=145;y=128;}
      while(h[y*n+x] && x<n-1) x++;
    } else {
      const bumps=Array.from({length:55},(_,k)=>[rand()*300-20,rand()*300-20,4+rand()*(k<12?56:20),(rand()-.55)*(k<12?42:11)]);
      let min=Infinity;
      for(let j=0;j<n;j++)for(let i=0;i<n;i++){
        let z=0;
        for(const [cx,cy,r,t] of bumps)z+=t*Math.exp(-((i-cx)**2+(j-cy)**2)/(r*r));
        const d=Math.hypot(i-146,j-101)/54;
        z+=5*Math.exp(-((d-1)**2)*24)-21*Math.exp(-(d**4)*2);
        h[j*n+i]=z; min=Math.min(min,h[j*n+i]);
      }
      for(let i=0;i<h.length;i++)h[i]-=min;
    }
    return {h,x,y,n,scale:1,city};
  }

  // Single-edge diffraction approximation along each TX-to-RX profile.
  function physical(scene,mhz,method){
    const {h,x,y,n,scale}=scene, out=new Float32Array(n*n);
    const z=h[y*n+x]+3, lambda=299.792458/mhz;
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const k=j*n+i,dx=i-x,dy=j-y,dz=h[k]+1-z;
      const r=Math.hypot(dx,dy)*scale,d=Math.max(1,Math.hypot(r,dz));
      let loss=20*Math.log10(4*Math.PI*d/lambda);
      if(method==="edge"){
        const steps=Math.max(Math.abs(dx),Math.abs(dy));
        let v=-Infinity;
        for(let t=1;t<steps;t++){
          const f=t/steps;
          const profile=h[Math.round(y+dy*f)*n+Math.round(x+dx*f)]-z-dz*f;
          v=Math.max(v,profile*Math.sqrt(2/(lambda*r*f*(1-f))));
        }
        if(v>-.78)loss+=6.9+20*Math.log10(Math.hypot(v-.1,1)+v-.1);
      }
      out[k]=loss;
    }
    return out;
  }

  function range(data){
    let lo=Infinity,hi=-Infinity;
    for(const v of data)if(Number.isFinite(v)){lo=Math.min(v,lo);hi=Math.max(v,hi);}
    return [lo,hi];
  }
  function palette(colors){
    const rgb=colors.map(c=>[1,3,5].map(p=>parseInt(c.slice(p,p+2),16)));
    return Array.from({length:256},(_,i)=>{
      const t=i/255*(rgb.length-1), a=Math.min(Math.floor(t),rgb.length-2);
      return rgb[a].map((v,j)=>v+(rgb[a+1][j]-v)*(t-a));
    });
  }
  function draw(canvas,scene,data,bounds,colors,input){
    const {n,h,x,y,city,scale}=scene, [lo,hi]=bounds;
    const lut=palette(colors), tmp=document.createElement("canvas");
    tmp.width=tmp.height=n;
    const t=tmp.getContext("2d"), im=t.createImageData(n,n);
    for(let k=0;k<data.length;k++){
      const val=data[k], q=clamp((val-lo)/(hi-lo||1));
      const color=Number.isFinite(val)?lut[Math.round(q*255)]:[207,213,221];
      let light=1;
      if(input&&!city){
        const dx=(k%n===n-1?val:h[k+1])-(k%n===0?val:h[k-1]);
        const dy=(k>=n*(n-1)?val:h[k+n])-(k<n?val:h[k-n]);
        light=1+.36*Math.tanh((dx+dy)*.83/scale);
        // Thin contours at constant height intervals.
        if(Math.abs(q*18-Math.round(q*18))<.025)light*=.86;
      } else if(city&&input&&val===0&&((h[k-n-1]||0)>0||(h[k-2*n-2]||0)>0))light=.87;
      else if(city&&!input&&h[k]>0)light=.68;
      for(let ch=0;ch<3;ch++)im.data[k*4+ch]=color[ch]*light;
      im.data[k*4+3]=255;
    }
    t.putImageData(im,0,0);
    const size=768;
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext("2d");
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";
    ctx.drawImage(tmp,0,0,size,size);
    const px=(x+.5)*size/n, py=(y+.5)*size/n;
    ctx.save();ctx.translate(px,py);
    ctx.shadowColor="#18283f88";ctx.shadowBlur=6;ctx.shadowOffsetY=2;
    ctx.fillStyle="#ff5632";ctx.strokeStyle="white";ctx.lineWidth=4;
    ctx.beginPath();ctx.arc(0,0,12,0,2*Math.PI);ctx.fill();ctx.stroke();
    ctx.shadowBlur=0;ctx.shadowOffsetY=0;
    ctx.fillStyle="#fff";ctx.beginPath();ctx.arc(0,0,3.7,0,2*Math.PI);ctx.fill();
    ctx.lineWidth=2;ctx.strokeStyle="#ffffffbc";ctx.beginPath();ctx.arc(0,0,21,0,2*Math.PI);ctx.stroke();
    ctx.restore();
    const dist=[.1,.2,.5,1,2,5,10,20,50,100,200,500,1000,2000,5000,10000].filter(d=>d<=n*scale*.21).pop();
    if(!dist)return;
    const bar=dist/(scale*n)*size;
    ctx.save();ctx.translate(28,py>size-95&&px<bar+55?73:size-29);
    ctx.lineWidth=4;ctx.strokeStyle="white";ctx.fillStyle="white";
    ctx.font="600 22px Segoe UI, sans-serif";ctx.shadowColor="#13273a";ctx.shadowBlur=5;ctx.shadowOffsetY=1;
    ctx.fillText(dist+" m",0,-14);ctx.beginPath();ctx.moveTo(1,-8);ctx.lineTo(1,0);ctx.lineTo(bar,0);ctx.lineTo(bar,-8);ctx.stroke();ctx.restore();
  }
  return {demo,physical,draw,range,land,heat,urban,error};
})();
