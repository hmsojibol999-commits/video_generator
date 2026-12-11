// Returned by the list_toolbox tool, so the render_html description can stay short.
export const TOOLBOX_DOC = `HTML page contract: define global DURATION and seek(t). seek must be a pure function of t.
Loaded before your scripts: window.VOICE, window.SFX, window.FX, and gsap (GSAP 3).

VOICE[i] = {start,end,text,words:[{text,start,end}]} in seconds, measured from the real speech.
Time every animation from VOICE, e.g. const DURATION = VOICE.at(-1).end + 1.5;

FX.p(t,at,dur,ease) 0..1 progress (ease: linear out inOut back elastic)
FX.show(el,t,{at,dur,out,from,dist,rotate}) enter/exit; from: left right up down zoom pop blur fade
FX.canvas(zIndex) full-screen canvas
FX.background(canvas,t,{style,base,colors}) style: aurora bokeh grid paper
FX.countdown(canvas,t,{at,dur,x,y,r,color,text}) ring timer (own canvas)
FX.confetti(canvas,t,{at,x,y,count}) (own canvas)
FX.camera(el,t,{at,dur,from,to}) slow zoom   FX.shake(el,t,{at,dur,power})
FX.typewriter(el,t,text,{at,cps})
FX.captions(el,t,voiceIndex,{color,scale}) karaoke caption synced to speech
FX.line(i) VOICE[i] with safe default    FX.rand(n) repeatable random
FX.sfx(at,name,volume) call once at load (not inside seek).
  names: whoosh swish pop click tick ding correct wrong riser

GSAP: build one paused timeline at load, then in seek call tl.seek(t, false).
Do not use CSS animations, setTimeout or requestAnimationFrame.

Images: call make_image, then pass {name:"x.jpg",url} in assets and use <img src="assets/x.jpg">.
Draw all text in HTML, never inside AI images.
Layout: fill the viewport. Vertical video: width 1080, height 1920. Bangla font: "Noto Sans Bengali".
Workflow: render_html with preview:true -> check_render shows frames -> fix -> render with preview:false.`;
