"""Offline measurement of observe.py PNGs, using Pillow only.

python3 bench/inspect_lens.py /tmp/nn-lens3 /tmp/nn-lens4
python3 bench/inspect_lens.py /tmp/nn-lens3 --span 3.392:30.267 --span 32.265:34.274
python3 bench/inspect_lens.py /tmp/nn-lens4 --span 1.639:28.639 --span 30.64:62.637

Times are seconds from capture start, at observed transitions. Boundaries are
[start,end); use visually verified spans excluding the test summary to interpret
lower-panel runs as advice. Without spans, gaps can include clip changes, and
the last lower-panel run may simply be a score. No OCR or semantic inference.
The exact half-swap test flags candidates, not proof of torn *letters*. It may
catch a bubble outline or ordinary independent editing on successive frames,
and misses events between samples or when both halves keep changing.
"""
import argparse
import hashlib
import json
import statistics
from itertools import groupby
from pathlib import Path

from PIL import Image


def load(folder):
    layout = folder/'layout.json'
    geometry = json.loads(layout.read_text()) if layout.exists() else dict(caption=[52,95,136],advice=146)
    y0, mid, y1 = geometry['caption']
    cache = {}
    with (folder / 'frames.jsonl').open() as stream:
        for line in stream:
            if not line.strip():
                continue
            row = json.loads(line)
            digest = row['h']
            if digest not in cache:
                with Image.open(folder / (digest + '.png')) as pic:
                    if pic.mode != 'L' or pic.size != (576, 288):
                        raise ValueError('Expected 576x288 lens alpha plane')
                    if hashlib.sha256(pic.tobytes()).hexdigest()[:16] != digest:
                        raise ValueError('Frame hash mismatch: ' + digest)
                    # Exclude header and both divider lines. Keep the outline:
                    # an incomplete bubble is itself a visible artifact.
                    bands = tuple(tuple(pic.crop((x, y, x+288, bottom)).tobytes()
                                        for x in (0, 288))
                                  for y, bottom in ((y0, mid), (mid, y1)))
                    panel = pic.crop((0, geometry['advice'], 576, 285))
                    lower = hashlib.sha256(panel.tobytes()).hexdigest()[:16] if panel.getbbox() else None
                    cache[digest] = dict(bands=bands, lower=lower,
                                         blank=pic.crop((0, y0, 576, y1)).getbbox() is None)
            yield dict(t=row['t'], h=digest, **cache[digest])


def runs(rows, key):
    for value, indices in groupby(range(len(rows)), key=lambda i: rows[i][key]):
        group = list(indices)
        yield value, group[0], group[-1]+1


def inspect(rows, start, end):
    subset = [r for r in rows if start <= r['t'] < end]
    if len(subset) < 2:
        raise ValueError('Need at least two samples per span')
    gaps = [b['t']-a['t'] for a, b in zip(subset, subset[1:])]
    if min(gaps) <= 0:
        raise ValueError('Non-monotonic sample clock')

    def interval(i, j):
        since = subset[i]['t']
        until = subset[j]['t'] if j < len(subset) else subset[-1]['t']
        return dict(t=since, until=until, seconds=round(until-since, 3),
                    samples=j-i, boundary=i == 0 or j == len(subset))

    # Require the exact before -> hybrid -> after pattern on one row.
    # Ignore the header, the other row, and the lower panel when matching.
    events = {}
    for band in (0, 1):
        for i in range(1, len(subset)-1):
            before = subset[i-1]['bands'][band]
            mixed = subset[i]['bands'][band]
            if before[0] == mixed[0] or before[1] != mixed[1]:
                continue
            for j in range(i+1, min(i+3, len(subset))):
                after = subset[j]['bands'][band]
                if after == mixed:
                    continue
                if mixed[0] == after[0] and mixed[1] != after[1]:
                    event = events.setdefault(i, dict(t=subset[i]['t'], rows=[]))
                    event['rows'].append(dict(row=band+1, samples=j-i,
                        seconds=round(subset[j]['t']-subset[i]['t'], 3),
                        old_right_ink=any(before[1]),
                        png=[subset[k]['h']+'.png' for k in (i-1, i, j)]))
                break

    blanks = [interval(i,j) for empty,i,j in runs(subset,'blank') if empty]
    panels = [dict(**interval(i,j), png=subset[i]['h']+'.png')
              for key,i,j in runs(subset,'lower') if key]
    return dict(first=subset[0]['t'], last=subset[-1]['t'], samples=len(subset),
                median_gap=round(statistics.median(gaps),3), max_gap=round(max(gaps),3),
                split_candidates=len(events), splits=list(events.values()),
                internal_blanks=[b for b in blanks if not b['boundary']],
                edge_blanks=[b for b in blanks if b['boundary']], lower_panel=panels)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folders', nargs='+', type=Path)
    parser.add_argument('--span', action='append', help='START:END in seconds. Repeat for each clip.')
    args = parser.parse_args()
    for folder in args.folders:
        rows = list(load(folder))
        for span in args.span or ['0:inf']:
            start, end = map(float, span.split(':'))
            print(json.dumps(dict(folder=str(folder), span=span, **inspect(rows,start,end))))
