'use client';

import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { HomepageSceneVariant } from './theme';

const W = 2048;
const H = 448;

// 同一条 360° 天际线切换调色板；窗户是真开洞，不另外绘制窗景。
// 仅在主题变化时绘制一次，不拉取纹理、不改变房间的灯光或 environment。
function paintHorizon(variant: HomepageSceneVariant) {
  const night = variant === 'night';
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d', { alpha: false })!;
  const fill = g.createLinearGradient(0, 0, 0, H);
  const sky = night
    ? ['#080e24', '#16284b', '#344664', '#343f61', '#14283f', '#0b1a2d']
    : ['#75abd5', '#9cc9e6', '#dbeaf4', '#c4dce9', '#a0c4df', '#83accc'];
  [0, .38, .61, .68, .77, 1].forEach((at, i) => fill.addColorStop(at, sky[i]));
  g.fillStyle = fill;
  g.fillRect(0, 0, W, H);

  // 分开布局与装饰的随机流，避免夜晚多点几盏灯就移动下一栋楼。
  const noise = (start: number) => {
    let state = start;
    return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
  };
  if (!night) {
    const glow = g.createRadialGradient(W*.315,H*.488,0,W*.315,H*.488,H*.23);
    glow.addColorStop(0,'#fff1cfda'); glow.addColorStop(.25,'#fff0d58c'); glow.addColorStop(1,'#ffefd100');
    g.fillStyle = glow; g.fillRect(0,0,W,H);
    g.fillStyle = '#fff5dc'; g.beginPath(); g.arc(W*.315,H*.488,4.2,0,Math.PI*2); g.fill();
    const r = noise(128); g.lineCap='round';
    for(let i=0;i<25;i++) {
      const x=r()*W, y=H*(.12+r()*.32), w=14+r()*68;
      g.strokeStyle = 'rgba(248,252,255,.19)'; g.lineWidth = .6+r()*1.7;
      g.beginPath(); g.moveTo(x,y); g.bezierCurveTo(x+w*.23,y+2,x+w*.66,y-3,x+w,y-5); g.stroke();
    }
  } else {
    const r = noise(744);
    for (let i=0;i<116;i++) {
      const x=r()*W,y=(.04+r()*.44)*H;
      g.fillStyle = ['#92b5cf80','#7799c16b','#c3a4ca80'][i%3];
      g.fillRect(x,y,i%7===0?1.8:1,1);
    }
  }
  const palettes = night
    ? ['#354462','#253858','#182f4b']
    : ['#c0d6e6','#b1ccdf','#98b9cf'];
  for(let layer=0;layer<3;layer++) {
    const layout=noise(3511+layer*89), lights=noise(731+layer);
    const bins=156-layer*24, step=W/bins, bottom=H*(.635+layer*.022);
    for(let i=0;i<bins;i++) {
      const w=step*(.65+layout()*.3), x=step*i+layout()*(step-w);
      const height=6+layout()**1.5*(24+layer*6);
      const y=bottom-height, roof=layout(), accent=lights();
      g.fillStyle=palettes[layer]; g.fillRect(x,y,w,height+1);
      if(roof>.54) g.fillRect(x+w*.15,y-3,w*.48,4);
      if(roof>.92) g.fillRect(x+w*.46,y-7,1,6);
      if (night && layer>0 && accent>.66) {
        g.fillStyle = accent>.91?'#c181a1':'#65a5be';
        g.fillRect(x+w*.22,y+2,w*.44,.85);
        for(let yy=y+6;yy<bottom-2;yy+=4.5) for(let xx=x+2;xx<x+w-2;xx+=3.5) {
          if (lights()>.78) {g.fillStyle = lights()>.77?'#c3a280':'#5d81a1';g.fillRect(xx,yy,1,.9);}
        }
      }
    }
    // 同一层的雾把楼脚融入地平线，保留背后较远的一层。
    const mist=g.createLinearGradient(0,bottom-6,0,bottom+3);
    const fog=night?'36,56,82':'175,204,222';
    mist.addColorStop(0,`rgba(${fog},0)`);mist.addColorStop(1,`rgba(${fog},1)`);
    g.fillStyle=mist;g.fillRect(0,bottom-6,W,9);
    g.fillStyle=`rgb(${fog})`;g.fillRect(0,bottom+3,W,2);
  }
  const water=g.createLinearGradient(0,H*.685,0,H);
  water.addColorStop(0,night?'#243852':'#afccde');
  water.addColorStop(.21,night?'#152b45':'#a9c9e0');
  water.addColorStop(1,night?'#0a192d':'#83acca');
  g.fillStyle=water;g.fillRect(0,H*.685,W,H);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

const vertexShader = `
  uniform mat4 projectionInverse;
  uniform mat4 cameraWorld;
  varying vec3 ray;
  void main(){
    vec4 cameraRay = projectionInverse * vec4(position.xy,1.,1.);
    ray = mat3(cameraWorld) * cameraRay.xyz;
    gl_Position = vec4(position.xy,1.,1.);
  }`;

const fragmentShader = `
  uniform sampler2D skyline;
  uniform float night;
  varying vec3 ray;
  void main(){
    vec3 dir=normalize(ray);
    // 有限远景随近景的相机平移产生轻微视差；纵向视角独立于屏幕比例。
    vec3 farDir=normalize(dir+cameraPosition/165.);
    vec2 uv=vec2(atan(farDir.z,farDir.x)/6.2831853+.5,clamp(.56+farDir.y*.93,0.,1.));
    vec3 col=texture2D(skyline,uv).rgb;
    // 只在地板下方的平面画网格。不创建含透明体的巨型地板或拦截点击。
    float depth=(cameraPosition.y+.30)/max(-dir.y,.0001);
    vec2 p=cameraPosition.xz+dir.xz*depth;
    float r=length(p);
    vec2 grid=p/1.25;
    vec2 aa=max(fwidth(grid),vec2(.0001));
    vec2 dist=abs(fract(grid+.5)-.5)/aa;
    float lines=1.-smoothstep(.15,1.0,min(dist.x,dist.y));
    float extent=(1.-smoothstep(10.,42.,r))*smoothstep(.009,.075,-dir.y)*step(0.,cameraPosition.y+.30);
    vec3 ink=mix(vec3(.85,.95,1.),vec3(.06,.46,.68),night);
    col=mix(col,ink,lines*extent*mix(.28,.29,night));
    float ring=abs(r-5.35);
    float edge=1.-smoothstep(.008,.008+max(fwidth(r)*1.3,.006),ring);
    float glow=.16*exp(-ring*15.);
    vec3 neon=mix(vec3(.13,.68,.92),vec3(.66,.23,.65),smoothstep(-2.,4.,p.x));
    col=mix(col,neon,night*extent*min(.72,edge*.64+glow));
    gl_FragColor=vec4(col,1.);
    #include <colorspace_fragment>
  }`;

const ignorePointer = () => {};

/** 单个背景 draw call：天空、三层城市、雾、透视地面及夜间环带，无动画循环。 */
export default function ExteriorEnvironment({ variant }: {variant: HomepageSceneVariant}) {
  const texture = useMemo(() => paintHorizon(variant),[variant]);
  const uniforms = useMemo(() => ({
    skyline: {value:texture}, night: {value:variant==='night'?1:0},
    projectionInverse: {value:new THREE.Matrix4()}, cameraWorld:{value:new THREE.Matrix4()},
  }),[texture,variant]);
  useEffect(() => () => texture.dispose(),[texture]);
  return <mesh name="room-exterior" frustumCulled={false} raycast={ignorePointer}
    renderOrder={-1000} onBeforeRender={(_gl,_scene,camera)=>{
      uniforms.projectionInverse.value.copy(camera.projectionMatrixInverse);
      uniforms.cameraWorld.value.copy(camera.matrixWorld);
    }}>
    <planeGeometry args={[2,2]} />
    <shaderMaterial vertexShader={vertexShader} fragmentShader={fragmentShader} uniforms={uniforms}
      toneMapped={false} depthWrite={false} />
  </mesh>;
}
