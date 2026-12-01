# Narration audio (macOS `say`), timings, captions (WebVTT) and the manifest for the video builder.
import json, os, re, subprocess, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from scenes import SCENES
HERE = os.path.dirname(os.path.abspath(__file__)); A = os.path.join(HERE, 'audio'); os.makedirs(A, exist_ok=True)
SPEAK = [  # how the voice should say things (captions keep the written form)
 (r'\bReticublox\b', 'Reh-tick-you-blocks'), (r'\bMOFs\b', 'moffs'), (r'\bCOFs\b', 'coffs'), (r'\bMOF-5\b', 'moff five'), (r'\bCOF-5\b', 'coff five'),
 (r'\bMOF\b', 'moff'), (r'\bCOF\b', 'coff'), (r'\bZIF-8\b', 'zif eight'), (r'\bHKUST-1\b', 'H K U S T one'), (r'\bRCSR\b', 'R C S R'),
 (r'rcsr\.net', 'R C S R dot net'), (r'\bpcu\b', 'P C U'), (r'\.cif\b', 'C I F'), (r'\bCIF\b', 'C I F'), (r'\bSTL\b', 'S T L'), (r'\b3MF\b', 'three M F'),
 (r'\bPNG\b', 'P N G'), (r'\bTIFF\b', 'tiff'), (r'\bPDF\b', 'P D F'), (r'\bZIP\b', 'zip'), (r'\b2D\b', 'two D'), (r'\b3D\b', 'three D'), (r'\bSMILES\b', 'smiles'),
]
def speakable(t):
    for a, b in SPEAK: t = re.sub(a, b, t)
    return t
def dur(path):
    out = subprocess.run(['afinfo', path], capture_output=True, text=True).stdout
    return float(re.search(r'estimated duration: ([\d.]+)', out).group(1))
t = 0.0; scenes = []; vtt = ['WEBVTT', '']
fmt = lambda x: f'{int(x // 3600):02d}:{int(x % 3600 // 60):02d}:{x % 60:06.3f}'
for s in SCENES:
    wav = os.path.join(A, s['id'] + '.aiff')
    subprocess.run(['say', '-v', 'Samantha', '-r', '172', '-o', wav, speakable(s['say'])], check=True)
    d = dur(wav)
    lead = 0.6 if s['id'] != '01-welcome' else 2.2   # title card shows a moment before the voice
    total = lead + d + 0.9
    frames = os.path.join(HERE, 'shots', s['id'] + '-frames')
    scenes.append({'id': s['id'], 'caption': s['caption'], 'image': os.path.join(HERE, 'shots', s['id'] + '.png'),
                   'frames': frames if os.path.isdir(frames) else None, 'hold': bool(s.get('clip')), 'audio': wav, 'start': t, 'audioStart': t + lead, 'duration': total,
                   'title': s['id'] in ('01-welcome', '27-end')})
    # captions: split narration into sentences, timed in proportion to length
    sents = re.findall(r'[^.!?]+[.!?]?', s['say']); sents = [x.strip() for x in sents if x.strip()]
    n = sum(len(x) for x in sents); c = t + lead
    for x in sents:
        dd = d * len(x) / n; vtt += [f'{fmt(c)} --> {fmt(c + dd)}', x, '']; c += dd
    t += total
json.dump({'width': 1920, 'height': 1080, 'fps': 30, 'scenes': scenes, 'total': t}, open(os.path.join(HERE, 'manifest.json'), 'w'), indent=1)
open(os.path.join(HERE, 'captions.vtt'), 'w').write('\n'.join(vtt))
print(f'{len(scenes)} scenes, {t / 60:.1f} min')
