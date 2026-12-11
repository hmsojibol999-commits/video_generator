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
FX.ease also has spring expo smooth. The helpers below are pure functions of t: call them in seek.
FX.scene(el,t,{at,end,fade}) show only in [at,end); returns local time
FX.reveal(el,t,{at,by,stagger,dur,from,dist}) word/char text reveal; by: word char (use word for Bangla); from: up down left right pop blur fade
FX.wipe(el,t,{at,dur,dir,out}) clip reveal; dir: left right up down circle
FX.curtain(el,t,{at,dur,dir,color}) full-screen transition panel; returns the moment to swap scenes
FX.strike(el,t,{at,dur,color}) line struck through a word   FX.mark(el,t,{at,dur,color}) highlighter swipe
FX.draw(svgNode,t,{at,dur}) draw a stroke (path, line, circle)   FX.counter(el,t,{at,dur,from,to,decimals,prefix,suffix})
FX.glow(el,t,{at,color,size,pulse}) text glow   FX.finish(canvas,t,{grain,vignette}) film grain + vignette on a top canvas
FX.line(i) VOICE[i] with safe default    FX.rand(n) repeatable random
FX.icon(name,{size,color,stroke,fill}) returns inline SVG line icon: el.innerHTML = FX.icon('check',{size:90,color:'#06d6a0'}). Animate it with FX.draw on its path or FX.show.
  names: check x plus minus arrow-right arrow-left arrow-up arrow-down star heart bulb clock book play sparkles target trophy flag bell mic speaker eye question warning sun cloud globe chat pencil flame bolt circle-check circle-x home user
FX.sfx(at,name,volume) call once at load (not inside seek).
  names: whoosh swish pop click tick ding correct wrong riser

GSAP: build one paused timeline at load, then in seek call tl.seek(t, false).
Do not use CSS animations, setTimeout or requestAnimationFrame.

Images: call make_image, then pass {name:"x.jpg",url} in assets and use <img src="assets/x.jpg">.
Transparent picture: ask make_image for the subject on a plain white background, then pass {name:"x.png",url,cutout:true} (name must end in .png). The white becomes transparent so it can sit on any background, move and scale.
Draw all text in HTML, never inside AI images.
Layout: fill the viewport. Vertical video: width 1080, height 1920. Bangla font: "Noto Sans Bengali".
Installed fonts (use exact names in font-family, add a fallback): Inter, Montserrat, Roboto, Open Sans, Lato, Quicksand, Comfortaa, Bebas Neue, Lobster Two, Space Grotesk, Sora, Manrope, IBM Plex Sans, IBM Plex Serif, JetBrains Mono, Noto Sans, Noto Sans Bengali, Noto Color Emoji (emoji). Poppins is NOT installed. Pick fonts to match the topic; do not use one font for every video.
Workflow: render_html with preview:true -> check_render shows 2 images: a contact sheet (big frames; give preview_times with 6 or fewer entries for the biggest frames) and a motion strip (8 frames, 0.2 s apart, from motion_at; default just before the second voice line) -> fix -> render with preview:false.`;
