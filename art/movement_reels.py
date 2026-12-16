"""Encode the paired Workbench and Blender frame sequences at normal and half speed."""
import json
import subprocess
import sys
from pathlib import Path

work = Path(sys.argv[1])
data = json.loads((work / 'movement.json').read_text())
track = data['tracks'][0]
fps = str(data['fps'])
length = len(track['frames'])
titles = {int(k) - 1: v for k, v in track['markers'].items()}


def label(text, x, y, size, first, last):
    return (f"drawtext=text='{text}':fontsize={size}:x={x}:y={y}:fontcolor=0xF2F0EC:"
            f"enable='between(n,{first},{last})'")


def encode(view, paths, graph, markers, count):
    args = ['ffmpeg', '-loglevel', 'error', '-y']
    for path in paths:
        args.extend(['-framerate', fps, '-i', str(work / path)])
    ends = [*list(markers)[1:], count]
    captions = ','.join(label(text, 18, 13, 21, i, j - 1)
                        for (i, text), j in zip(markers.items(), ends))
    normal = label('1×', 'w-tw-18', 14, 20, 0, count)
    slow = label('0.5×', 'w-tw-18', 14, 20, 0, count)
    filters = (graph + 'format=yuv420p,setsar=1,pad=iw:ih+48:0:48:color=0x16191F,'
               + captions + ',split[normal][slow];'
               + f'[normal]{normal}[one];[slow]{slow},setpts=2*PTS[half];'
               + f'[one][half]concat=n=2:v=1:a=0,fps={fps}[out]')
    args.extend(['-filter_complex', filters, '-map', '[out]', '-crf', '19', '-preset', 'fast',
                 '-movflags', '+faststart', str(work / f'Movement-{view}.mp4')])
    subprocess.run(args, check=True)


encode('Blender', ['blender/%04d.png'], '[0:v]', titles, length)
# The arm cameras in review_movement.mjs record only standing, running and waving.
clips = {text: j-i for (i, text), j in zip(titles.items(), [*list(titles)[1:], length])}
for name in ('Standing · weight shift', 'Run · stride', 'Friendly wave'):
    titles[length] = 'Hands   /   ' + name.split(' · ')[0]
    length += clips[name]
encode('Workbench', [d + '/%04d.jpg' for d in ('front', 'side', 'hands', 'reverse')],
       '[0:v][1:v]hstack=inputs=2[a];[2:v][3:v]hstack=inputs=2[b];[a][b]concat=n=2:v=1:a=0,',
       titles, length)
