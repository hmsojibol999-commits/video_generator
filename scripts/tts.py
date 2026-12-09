import asyncio, json, subprocess, os
import edge_tts

async def tts_with_retry(text, voice, out, attempts=3):
    for i in range(attempts):
        try:
            await edge_tts.Communicate(text, voice).save(out)
            return
        except Exception as e:
            if i == attempts - 1: raise
            await asyncio.sleep(2)

async def main():
    with open('content/script.json') as f:
        data = json.load(f)
    os.makedirs('out/voice', exist_ok=True)
    voice = data.get('voice', 'en-US-AriaNeural')
    timeline = []
    total = 0.0
    for i, line in enumerate(data['lines']):
        out = f'out/voice/{i:02d}.mp3'
        print(f'[{i+1}/{len(data["lines"])}] {line["text"][:50]}')
        await tts_with_retry(line['text'], voice, out)
        dur = float(subprocess.check_output([
            'ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0', out
        ]).decode().strip())
        start = max(line.get('at', 0), total)
        timeline.append({'file': out, 'start': start, 'duration': dur, 'scene': line.get('scene')})
        total = start + dur + 0.4
    with open('out/timeline.json','w') as f:
        json.dump({'timeline': timeline, 'total': total + 0.5}, f)
    print(f'Total: {total:.2f}s')

asyncio.run(main())
