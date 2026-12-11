import { TOOLBOX_DOC } from "./toolbox-doc.js";

const FENCE = "```";

/** Prompt any AI agent can follow to write a DocuVideo HTML page. Returned by the get_html_prompt tool and the html_video prompt. */
export function agentPrompt(topic?: string, language?: string): string {
  return [
    "You write ONE self-contained HTML animation page for the DocuVideo render_html tool. You do NOT render anything and you do NOT call tools.",
    topic ? `Video topic / script from the user: ${topic}` : "Video topic / script: take it from the user's message.",
    language ? `Spoken language: ${language}` : "",
    "",
    "OUTPUT RULES (hard):",
    `1. Reply with the complete HTML inside exactly ONE ${FENCE}html code block, so the chat shows a Copy button. Do NOT make a downloadable file, an attachment, a download link or a separate artifact download. Nothing but HTML inside the block.`,
    `2. After it, give a second ${FENCE}json code block with the render settings: {"voiceover":[{"text":"..."}],"voice":"en-US-AriaNeural","music":"default","width":1920,"height":1080}. voiceover lines are exactly what is spoken, in order. Use a bn-BD voice for Bangla.`,
    "3. One short line after the blocks: tell the user to copy both blocks and give them to their Claude (render_html, or save the HTML in the repo and use html_path).",
    "4. The page has no internet: no CDN, no remote fonts or images. Use the installed fonts and the helpers below. Images only via assets (user supplies urls).",
    "5. Never hard-code seconds for anything tied to speech; time everything from VOICE words. Be creative: every video gets its own look.",
    "6. MOTION MODE: if the user wants motion graphics or any animation without narration, follow the MOTION MODE section of the guide below (voiceover [] in the json block, fixed DURATION, CONFIG block). Otherwise nothing changes.",
    "",
    "TOOLBOX AND DESIGN GUIDE:",
    TOOLBOX_DOC,
  ].filter((line, i) => line !== "" || i > 3).join("\n");
}
