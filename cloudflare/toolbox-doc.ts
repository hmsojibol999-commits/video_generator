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
FX.icon(name,{size,color,stroke,fill}) returns inline SVG line icon: el.innerHTML = FX.icon('check',{size:90,color:'#06d6a0'}). Animate it with FX.draw on its path or FX.show.
  names: check x plus minus arrow-right arrow-left arrow-up arrow-down star heart bulb clock book play sparkles target trophy flag bell mic speaker eye question warning sun cloud globe chat pencil flame bolt circle-check circle-x home user
FX.sfx(at,name,volume) call once at load (not inside seek).
  names: whoosh swish pop click tick ding correct wrong riser slide strike highlight reveal
  Match the sound to the motion, at the word's start in VOICE: slide = element glides in, strike = FX.strike, highlight = FX.mark, pop = icon or word pops, reveal = answer or new idea appears, whoosh = scene change. Voice is ducked-under automatically.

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
Workflow: render_html with preview:true -> check_render shows 2 images: a contact sheet (big frames; give preview_times with 6 or fewer entries for the biggest frames) and a motion strip (8 frames, 0.2 s apart, from motion_at; default just before the second voice line) -> fix -> render with preview:false.`;
