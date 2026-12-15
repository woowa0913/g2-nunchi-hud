"""Match actual simulator captures with synthetic trials. No mic or audio output.

Run from parenting/ after "python3 bench/observe.py FOLDER 390 --trials".
python3 bench/report_lens.py FOLDER
python3 bench/report_lens.py FOLDER --cases 4,5,7 --video /tmp/parenting.mp4
"""
from pathlib import Path
from statistics import median
import argparse
import json
import subprocess
from PIL import Image
from inspect_lens import load, inspect


def segments(folder):
    start = None
    hints = []
    for line in (folder / 'events.jsonl').read_text().splitlines():
        event = json.loads(line)
        msg = event['msg']
        fields = msg.split(' ', 3)
        if msg.startswith('PARENT_CLIP ') and fields[2] == 'start':
            start = event['t']
            hints = []
        if msg.startswith('PARENT_HINT '):
            hints.append({'time': event['t'], 'text': json.loads(msg.split(' ', 2)[2])})
        if msg.startswith('PARENT_RESULT '):
            result = json.loads(msg.split(' ', 1)[1])
            yield start, event['t'], result, hints
            start = None


def summarize(rows, trials):
    items = []
    for start, end, result, hints in trials:
        frames = inspect(rows, start, end) if start is not None else {}
        item = {key: result.get(key) for key in (
            'index', 'name', 'pass', 'error', 'scores', 'roles', 'intent', 'wording', 'timings'
        )}
        # Never turn a missing latency measurement or a split-frame artifact
        # into a synthesized timing. Keep both the SDK and lens observations.
        item.update(start=start, end=end, hints=hints if start is not None else [], lens=frames)
        items.append(item)
    times = [t for item in items for t in (item['timings'] or [])]
    return {
        'trials': len(items),
        'passed': sum(bool(i['pass']) for i in items),
        'sdk_ack_median_ms': median(times) if times else None,
        'sdk_ack_ms': times,
        'items': items
    }


def encode(folder, rows, trials, destination):
    # The simulator PNG is green (0,255,0) with brightness in alpha. Composite
    # the recorded plane on black. Preserve timing; do not interpolate frames.
    if not trials or not any(t[0] is not None for t in trials):
        raise ValueError('No complete clips')
    command = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo',
               '-pix_fmt', 'rgb24', '-s', '576x288', '-framerate', '8', '-i', '-',
               '-an', '-c:v', 'libx264', '-vf', 'scale=1152:576:flags=lanczos',
               '-crf', '14', '-preset', 'fast', '-pix_fmt', 'yuv420p',
               '-movflags', '+faststart', str(destination)]
    black = Image.new('L', (576, 288))
    index = 0
    previous = None
    proc = subprocess.Popen(command, stdin=subprocess.PIPE)
    try:
        for start, end, _, _ in trials:
            if start is None:
                continue
            for tick in range(round((end-start)*8)):
                target = start + tick/8
                while index+1 < len(rows) and rows[index+1]['t'] <= target:
                    index += 1
                digest = rows[index]['h']
                if previous != digest:
                    with Image.open(folder / (digest+'.png')) as alpha:
                        rgb = Image.merge('RGB', (black, alpha, black)).tobytes()
                    previous = digest
                proc.stdin.write(rgb)
    finally:
        proc.stdin.close()
        if proc.wait():
            raise RuntimeError('ffmpeg encode failed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    parser.add_argument('--cases', type=lambda s: {int(v) for v in s.split(',')})
    parser.add_argument('--video', type=Path)
    args = parser.parse_args()
    rows = list(load(args.folder))
    trials = [t for t in segments(args.folder) if not args.cases or t[2]['index'] in args.cases]
    results = summarize(rows, trials)
    print(json.dumps(results, ensure_ascii=False, indent=2))
    if args.video:
        encode(args.folder, rows, trials, args.video)
