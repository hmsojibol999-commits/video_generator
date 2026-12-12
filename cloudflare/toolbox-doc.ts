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
FX.stagger(box,t,times,{from,dist,dur}) children of box enter one by one at times[i] (use VOICE word starts)
FX.bars(box,t,[{label,value,color}],{at,dur,delay,max,size,color,track,valueFmt}) animated horizontal bar chart in an empty div; give each bar its own FX.sfx
FX.lineChart(canvas,t,values,{at,dur,x,y,w,h,colors,width,fill,dots,grid,min,max}) line chart drawn left to right on its own canvas; values [..] or [[..],[..]] for several lines; colors must be #rrggbb. FX.pie(canvas,t,[values],{at,dur,x,y,r,colors,gap}) and FX.donut(...,{center: text or fn(progress)}) sweep in clockwise. Each chart needs its own FX.canvas. Sound: counter or tick.
FX.parallax([backEl,...frontEl],t,{at,dur,dx,dy,zoom,depths}) layers move by different amounts (sets transform: use wrapper divs). Sound: swoosh_up or wind.
FX.snow / FX.fire / FX.smoke (canvas,t,{at,end,...}) particle presets, each on its own canvas. snow {count,speed,wind,color}; fire {x,y,w,height,count,size}; smoke {x,y,w,height,count,size,color}. Sound: wind, crackle, hum at volume .1.
FX.flip(a,b,t,{at,dur,axis}) 3D card flip: a turns away and b (optional) turns in at the same spot (position:absolute wrappers, not FX.scene elements); returns the swap moment. Sound: whoosh_fast.
FX.chroma(el,t,{at,dur,power,angle,hold}) red/cyan colour-split pulse. FX.motionBlur(el,t,{at,dur,dir,power,mode}) directional blur; mode in (settles) out pulse. Both set filter: use on wrappers, not on FX.show elements. Sound: glitch, whoosh.
FX.morph(el,t,from,to,{at,dur,style}) text morph; style fade (blur cross-fade, any length) or scramble (letters flicker then settle, best in JetBrains Mono); both texts must be spoken. Sound: magic or glitch.
FX.icon(name,{size,color,stroke,fill}) returns inline SVG line icon: el.innerHTML = FX.icon('check',{size:90,color:'#06d6a0'}). Animate it with FX.draw on its path or FX.show.
  names: check x plus minus arrow-right arrow-left arrow-up arrow-down star heart bulb clock book play sparkles target trophy flag bell mic speaker eye question warning sun cloud globe chat pencil flame bolt circle-check circle-x home user
FX.sfx(at,name,volume) call once at load (not inside seek).
  names: whoosh swish pop click tick ding correct wrong riser slide strike highlight reveal
  Match the sound to the motion, at the word's start in VOICE: slide = element glides in, strike = FX.strike, highlight = FX.mark, pop = icon or word pops, reveal = answer or new idea appears, whoosh = scene change. Voice is ducked-under automatically.
More sounds, all built in (same FX.sfx call or sfx list; soft and synthesized, nothing to upload). Names by group:
ui: blip beep double_beep lock unlock toggle notify success error swipe select back key typing camera scan ping sonar message
transition: whoosh_fast whoosh_long swoosh_up swoosh_down impact boom sub_drop reverse stinger rise_hit transition_hit glitch static tv_off power_up power_down rewind fast_forward teleport record_scratch
alert-scifi: alarm siren warning hum drone laser laser_charge zap beam engine hyperspace launch hud_on data countdown flatline heartbeat boing magic fill counter
nature: wind rain thunder waves crackle drip splash bubbles bubble
object: knock door_close footstep footsteps stomp thud clap snap ticktock bell gong coin cash sparkle chime harp pluck page write stamp crumple glass explosion
music-sport-game: drumroll crash kick snare hat tom applause cheer air_horn buzzer whistle ball_bounce net levelup fail tada ding_dong swell pad tension riser_long
Sound design: layer two sounds for big moments (impact + whoosh_fast together, or riser_long then boom); volume .15-.4 for one-shots and .08-.2 for ambience (wind rain hum drone engine pad); never more than 3 sounds at the same instant; leave a short silence before a big hit; match the sound to the motion (counter = counter or tick, alert = alarm or warning, scan = scan or ping, glitch = glitch + static, sports = air_horn buzzer whistle cheer applause). An unknown name is skipped and listed in the render report.

GSAP: build one paused timeline at load, then in seek call tl.seek(t, false).
Do not use CSS animations, setTimeout or requestAnimationFrame.

Images: call make_image, then pass {name:"x.jpg",url} in assets and use <img src="assets/x.jpg">.
Pictures are free, and the user's words decide. If the user asks for a picture video, use pictures through the WHOLE video wherever an example, word, rule or situation can be shown (never half pictures, half text); if the user asks for a text video, use none; if unsure, use none. Nothing else about pictures is fixed: count, size, position, crop, background color, style (photo, illustration, flat, 3D, paper cut...), mood and animation are your own creative choice for every video, or exactly what the user asked for. make_image gives square pictures: crop and shape them with CSS (object-fit, border-radius, clip-path, mask) or place them full-bleed, in cards, collages, split screens. A cut-out is optional: for one, ask for the subject on a plain white background and pass {name:"x.png",url,cutout:true} (name must end in .png); the white becomes transparent so it can sit on any background, move and scale. Otherwise use the picture as it is, with any background. Look at every picture make_image returns: the subject must match the spoken line, else make another. Time picture entrances and moves from VOICE words and give them FX.sfx like every other motion. Measure size and place for the real viewport: inside the safe margin, clear of captions and spoken text.
Draw all text in HTML, never inside AI images.
Layout: fill the viewport. Vertical video: width 1080, height 1920. Bangla font: "Noto Sans Bengali".
Installed fonts (use exact names in font-family, add a fallback): Inter, Montserrat, Roboto, Open Sans, Lato, Quicksand, Comfortaa, Bebas Neue, Lobster Two, Space Grotesk, Sora, Manrope, IBM Plex Sans, IBM Plex Serif, JetBrains Mono, Noto Sans, Noto Sans Bengali, Noto Color Emoji (emoji). Poppins is NOT installed. Pick fonts to match the topic; do not use one font for every video.
RULES (hard): 1. Show ONLY text that is spoken. No extra labels, titles, footers, hints or decoration text; every visible word must be in the voice line at that moment (karaoke captions count).
2. Every animation, sound and highlight starts from a VOICE word time (VOICE[i].words[k].start), never from a guessed number. Do not use fixed seconds for anything tied to speech.
3. The video is rendered at 60 fps with 2x supersampling: use thin lines and small details freely, but keep motion smooth (pure functions of t, no jumps).
4. EVERY visible motion gets its own FX.sfx at the exact time it starts: each element entrance (loop over the elements, pick the sound by kind), strike-through, highlight, meter or bar fill, arrow draw and scene exit. A silent animation is a bug.
DESIGN (read before writing the page). Everything in DESIGN is a suggestion, never a rule or template: the user's request and your own better idea always win. Every video gets its own look; never reuse the palette, fonts or layout of an earlier video or of any example here.
1. Brief first, in 4 lines: topic mood; 3-4 colors with roles (background, text, accent, warning); one heading font and one body font from the installed list; a layout motif (card, split, full-bleed, list, timeline) and a motion character (snappy, calm, playful, serious).
2. Style follows the topic. Grammar or rules: calm, paper or grid background, mark/strike/underline to teach. Vocabulary or slang: bold saturated colors, pop and zoom, big words. Pronunciation: dark background, mic/speaker icons, large phonetic text. Common mistakes: red/green contrast, strike then correct, split before/after. Stories: warm tones, soft aurora or bokeh, slower reveal. Exams and business: navy or neutral, counters, clean lines. Kids: bright, rounded fonts (Quicksand, Comfortaa), icons and cut-out pictures.
3. Vary scenes: change the layout every scene (not centered text each time), mix FX.show directions, use wipe or curtain between topics, at most 2 scenes with the same background style. Something on screen should change every 1.5-3 s, tied to a VOICE line.
4. Readability: headline at least 64 px on a 1080 px wide video and at most 2 lines, strong contrast, 80 px safe margin, captions in the lower third without covering key content. Bangla text: word reveal, Noto Sans Bengali, slightly larger size.
5. Polish: FX.finish grain+vignette kept subtle; keep sfx soft and varied (volume .15-.4) but every motion still gets one (hard rule 4). Use as many pictures or icons as the idea needs.
6. After preview: if the contact-sheet frames look alike (same colors, same layout), redesign before the final render. Check the motion strip for overlap, clipped text and jumps.
Workflow: render_html with preview:true -> check_render shows 2 images: a contact sheet (big frames; give preview_times with 6 or fewer entries for the biggest frames) and a motion strip (8 frames, 0.2 s apart, from motion_at; default just before the second voice line) -> fix -> render with preview:false.

MOTION MODE (OPT-IN, separate from everything above). Use it ONLY when the user asks for motion graphics, a broadcast package, a title sequence, a map or route animation, a HUD, or any animation without narration. Every explainer rule above stays unchanged for normal videos.
In Motion Mode: voiceover is [] and music is "none" unless the user wants music. Define a fixed const DURATION (for example 20). VOICE is empty, so do not use VOICE or captions; time everything from one CONFIG block at the top of the script.
CONFIG block (required): const CONFIG = { colors:{...}, fonts:{...}, text:{...}, T:{ routeStart:1.0, pinA:2.0, ... } }. Put every color, font, text string and start time there and read them everywhere. Then one value can be changed with the edits parameter (find/replace) without touching any other element. When the user says what must stay, change only that CONFIG value.
Rules that change in Motion Mode: (1) visible text may be titles, labels, numbers, names and credits, not only spoken words; keep it short. (2) Times come from CONFIG.T, not VOICE. Rules 3 and 4 still apply: pure functions of t, and every motion gets FX.sfx at its start time (fixed times from CONFIG.T).
Brief first (6 lines): size (1920x1080 or 1080x1920), DURATION, elements in order with start times, palette (3-4 colors), fonts, what to avoid (for example neon or glossy 3D), what must stay on edits.
Extra helpers (pure, call in seek): FX.noise(canvas,t,{at,dur,intensity,fps,scale}) TV static on an FX.canvas; FX.scanlines(canvas,t,{opacity,gap,roll}); FX.glitch(el,t,{at,dur,power}) RGB jitter; FX.flicker(el,t,{at,dur,min,fps}); FX.clock(el,t,{at,from,rate,freeze,prefix,format}) clock text (format hms or ms) that stops at freeze; FX.along(el,pathNode,t,{at,dur,kind,rotate}) move an SVG node or HTML element along an SVG path, returns 0..1; FX.pulse(el,t,{at,period,from,to,end}) looping ring. Use glitch and flicker on a wrapper element, not on one that FX.show controls.
Building blocks with the helpers: route or orbit = SVG path + FX.draw + FX.along + FX.counter for distance; score bug or tracker = corner div with FX.show from left or up; stat card = side card with FX.show from right + FX.counter; replay wipe = FX.curtain or FX.wipe; alert state = color change + FX.shake + FX.noise + red banner; HUD = thin frame, JetBrains Mono, FX.typewriter + FX.clock; vertical version = same CONFIG, width 1080 and height 1920, and only the layout values in CONFIG change.
Sound in Motion Mode (any name from the lists above): tick = counter steps, slide = card or banner enters, whoosh = wipe or scene change, pop = pin drop, riser = just before an alert, wrong = alert hit, reveal = title lands, click = HUD element locks.
Realistic video clips are not available: use make_image stills (square, crop with CSS) with FX.camera for slow moves, or draw in SVG. Do not promise video clips.

ENGINE V4 (pure, call in seek; canvas effects need their own FX.canvas; end of line = sound hint for FX.sfx)
Camera, on wrapper divs: FX.quake(el,t,{at,dur,power,rot}) impact | FX.push(el,t,{at,dur,from,to,x,y}) x,y in % swoosh_up | FX.focus(el,t,{at,dur,from,to}) blur px, swish. push and quake both set transform, focus and grade both set filter: give each its own wrapper.
Look: FX.vignette(c,t,{at,end,strength}) | FX.grain(c,t,{at,end,amount}) static .1 | FX.crt(c,t,{at,end,scan}) glitch | FX.grade(el,t,{look,at,dur,amount}) look: warm cool noir vintage cinema neon dream; swell | FX.rays(c,t,{at,end,x,y}) pad | FX.flare(c,t,{at,dur,x,y,size}) sparkle
Particles: FX.explosion(c,t,{at,x,y,size}) explosion | FX.shatter(c,t,{at,x,y,w,h,cols,rows,colors:['r,g,b']}) glass; hide your element at at | FX.rain(c,t,{at,end,angle}) rain .1 | FX.lightning(c,t,{at,dur,x,seed}) thunder | FX.ripple(c,t,{at,x,y,maxR,squash}) splash or drip
Text and layout: FX.maskReveal(el,t,{at,dur,dir,soft}) swish | FX.barRace(c,t,[{name,color,values:[..]}],{at,dur,y,rowH,labels}) counter | FX.progressRing(c,t,{at,dur,x,y,r,value:0..1,color,clear}) fill; clear:false for extra rings | FX.lowerThird(el,t,{at,out,bottom,left,color}) slide | FX.splitScreen(a,b,t,{at,dur,dir}) full-screen wrappers, whoosh. Also FX.wipe (swoosh_up) and FX.typewriter (typing).
3D: FX.d3.draw(canvas,t,scene) scene={camera:{pos,target,fov,roll},lights:[{dir or pos,i,color}],ambient,fog:{near,far,color},floor:{y,shadow},objects:[{geo,pos,rot (degrees),scale,mat,opacity,children}]}; returns {project([x,y,z])} to pin HTML text. geo: name or [name,args] of box plane sphere cylinder cone torus lathe extrude grid, or {v,f}. mat: color or {color:'#hex',metal,shine,gloss,emissive,glow,glass,alpha,wire,edge,double}. FX.d3.orbit(t,{at,dur,radius,height,from,turns,target}) gives camera; FX.d3.ring(n,radius,(i,pos,angle)=>object). Build any object from parts. Sound: hum, whoosh per move.
Preview first (preview:true or draft:true), then the final render.`;
