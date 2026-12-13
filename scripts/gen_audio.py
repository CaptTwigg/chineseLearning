"""Generate app audio with edge-tts (run once at build time; outputs are committed).

Outputs (public/audio):
  {f,m}/{itemId}.mp3        normal speed
  {f,m}/{itemId}_slow.mp3   0.7x speed
  {f,m}/syl/{syl}.mp3        isolated syllable+tone (e.g. ma3)
  syllables.json             list of available syllables
Existing files are skipped, so the script is resumable.
Usage: python scripts/gen_audio.py [--only-items] [--only-syllables]
"""
import asyncio
import json
import sys
from pathlib import Path

import edge_tts

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "audio"
VOICES = {"f": "zh-CN-XiaoxiaoNeural", "m": "zh-CN-YunxiNeural"}
CONCURRENCY = 8


async def synth(text: str, voice: str, path: Path, rate: str = "+0%") -> None:
    if path.exists() and path.stat().st_size > 0:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(4):
        try:
            await edge_tts.Communicate(text, voice, rate=rate).save(str(path))
            return
        except Exception as e:  # network hiccups: retry with backoff
            if attempt == 3:
                print(f"FAILED {path.name}: {e}")
            await asyncio.sleep(2 * (attempt + 1))


async def main() -> None:
    args = set(sys.argv[1:])
    jobs: list[tuple[str, str, Path, str]] = []
    if "--only-syllables" not in args:
        for f in sorted((ROOT / "src" / "data" / "content").glob("*.json")):
            for it in json.loads(f.read_text(encoding="utf-8"))["items"]:
                for v, voice in VOICES.items():
                    jobs.append((it["hanzi"], voice, OUT / v / f"{it['id']}.mp3", "+0%"))
                    jobs.append((it["hanzi"], voice, OUT / v / f"{it['id']}_slow.mp3", "-30%"))
    if "--only-items" not in args:
        syl_map = json.loads((ROOT / "scripts" / "syllable-chars.json").read_text(encoding="utf-8"))
        for syl, ch in syl_map.items():
            for v, voice in VOICES.items():
                jobs.append((ch, voice, OUT / v / "syl" / f"{syl}.mp3", "-10%"))
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / "syllables.json").write_text(json.dumps(sorted(syl_map)), encoding="utf-8")

    sem = asyncio.Semaphore(CONCURRENCY)
    done = 0

    async def run(job):
        nonlocal done
        async with sem:
            await synth(*job)
        done += 1
        if done % 200 == 0:
            print(f"{done}/{len(jobs)}", flush=True)

    await asyncio.gather(*(run(j) for j in jobs))
    print(f"done {len(jobs)} jobs")


if __name__ == "__main__":
    asyncio.run(main())
