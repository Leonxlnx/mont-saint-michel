# usage: python -I tools/encode.py <framesdir> <out.mp4> [crf] [fps]  -- concatenates shots in film order + music
import json, os, sys, subprocess, shutil
fd, out = sys.argv[1], sys.argv[2]; crf = sys.argv[3] if len(sys.argv) > 3 else '18'; fps = sys.argv[4] if len(sys.argv) > 4 else '30'
shots = sorted([s for s in json.load(open('src/world/shots.json')) if s.get('film')], key=lambda s: s['film']['start'])
allp = os.path.join(fd, '_all'); shutil.rmtree(allp, ignore_errors=True); os.makedirs(allp)
n = 0
for s in shots:
    d = os.path.join(fd, s['id'])
    for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        os.link(os.path.join(d, f), os.path.join(allp, f'{n:05d}.png')); n += 1
print('frames', n)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', fps, '-i', os.path.join(allp, '%05d.png'), '-i', 'audio/film_music.wav',
                '-c:v', 'libx264', '-preset', 'slow', '-crf', crf, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', out], check=True)
shutil.rmtree(allp)
