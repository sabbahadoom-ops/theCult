#!/usr/bin/env python3
"""효과음을 itch.io의 CC0 팩에서 골라 게임에 넣는다.

사용법:  python3 -I tools/prep_sfx.py --lofi <폴더> --qvantor <폴더> --sfxmint <폴더>     (ffmpeg, numpy 필요)
입력 (모두 CC0 1.0, 팩 전체는 저장소에 넣지 않는다):
  lofi     Lo-Fi Horror SFX (The2000demon, https://the2000demon.itch.io/lofi-horror-sfx) — 압축을 푼 폴더 (OGG/…)
  qvantor  Magic Sound Effects (Qvantor, https://qvantor.itch.io/magic-sfx-spells-sparkles-teleports-portals) — OGG/ 가 든 폴더
  sfxmint  Action Game SFX Starter (sfxmint, https://sfxmint.itch.io/action-game-sfx-starter) — wav/ 가 든 폴더
출력:
  sfx/<이름>[-n].mp3   모노 44.1kHz 64kbps. 꼬리를 잘라 내고 끝을 줄여 끝낸다. 최고점 -1dBFS로 맞춘다
  data/sfx.json        이름 → { files: [...], gain, vary, source }

이름은 게임에서 부르는 이름이다 (audio.js play). 여러 파일이면 칠 때마다 하나를 고른다.
"""
import argparse, json, os, subprocess, sys, tempfile, wave
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
OUT = os.path.join(ROOT, 'sfx')
SR = 44100

# 한 겹: (팩, 팩 안의 경로, 시작 s, 최대 길이 s, 늦출 s, 크기)
def L(pack, path, start=0.0, dur=None, delay=0.0, gain=1.0):
    return (pack, path, start, dur, delay, gain)

LO, QV, SM = 'lofi', 'qvantor', 'sfxmint'
SOUNDS = {
    # 이름: (변형 목록 — 각 변형은 겹 목록, 최대 길이, 게임 안 크기, 높낮이 흔들림)
    'step':    ([[L(LO, f'OGG/footsteps/step_concrete_0{i}.ogg')] for i in range(1, 5)], 0.3, 0.32, 0.05),
    'bump':    ([[L(LO, 'OGG/objects/door_knock_3x.ogg', 0, 0.32)]], 0.32, 0.5, 0.04),
    'door':    ([[L(LO, 'OGG/objects/door_creak_short.ogg')]], 1.1, 0.42, 0.03),
    'locked':  ([[L(LO, 'OGG/objects/lock_rattle_locked.ogg')]], 1.1, 0.5, 0),
    'unlock':  ([[L(LO, 'OGG/objects/lock_latch_01.ogg')]], 0.8, 0.55, 0),
    'shutter': ([[L(LO, 'OGG/objects/chain_rattle.ogg')]], 1.9, 0.5, 0),
    'stairs':  ([[L(LO, f'OGG/footsteps/step_concrete_0{1 + k % 4}.ogg', delay=k * 0.17, gain=1 - k * 0.1) for k in range(5)]], 1.2, 0.38, 0),
    'item':    ([[L(LO, 'OGG/ui/ui_item_pickup.ogg')]], 1.4, 0.5, 0),
    'save':    ([[L(LO, 'OGG/ui/ui_save_game.ogg')]], 2.5, 0.5, 0),
    'switch':  ([[L(LO, 'OGG/objects/light_switch_click.ogg')]], 0.5, 0.45, 0),
    'power':   ([[L(LO, 'OGG/objects/light_switch_click.ogg'), L(LO, 'OGG/objects/light_flicker_buzz.ogg', delay=0.12, gain=0.8)]], 3.4, 0.4, 0),
    'alert':   ([[L(LO, 'OGG/presence/creature_growl_low.ogg')]], 2.5, 0.6, 0.04),
    'examine': ([[L(LO, 'OGG/objects/paper_rustle_note.ogg', 0, 0.55)]], 0.55, 0.3, 0.06),
    'cursor':  ([[L(LO, 'OGG/ui/ui_hover.ogg')]], 0.4, 0.25, 0),
    'clue':    ([[L(LO, 'OGG/stingers/discovery_sting.ogg')]], 2.4, 0.4, 0),
    'battle':  ([[L(LO, 'OGG/stingers/stinger_hit_low_01.ogg')]], 2.1, 0.7, 0),
    'battle:boss': ([[L(QV, 'OGG/summoning-spell.ogg'), L(LO, 'OGG/stingers/stinger_hit_low_02.ogg', delay=1.5, gain=0.8)]], 3.8, 0.7, 0),
    'hit:blunt': ([[L(LO, 'OGG/objects/door_slam_02.ogg', 0, 0.5)]], 0.5, 0.7, 0.06),
    'hit:slash': ([[L(SM, 'wav/fantasy/sword-clash-06.wav', 0, 0.55)]], 0.55, 0.55, 0.05),
    'hit:shot':  ([[L(SM, 'wav/fantasy/impact-bow-21.wav', 0, 0.5)]], 0.5, 0.65, 0.05),
    'crit':    ([[L(LO, 'OGG/presence/creature_step_heavy.ogg', 0, 0.8)]], 0.8, 0.65, 0),
    'resist':  ([[L(SM, 'wav/fantasy/sword-clash-05.wav', 0, 0.8)]], 0.8, 0.5, 0.04),
    'absorb':  ([[L(QV, 'OGG/magic-vortex-swirl.ogg', 0, 1.4)]], 1.4, 0.55, 0),
    'hurt':    ([[L(LO, 'OGG/objects/door_slam_01.ogg', 0, 0.6), L(LO, 'OGG/presence/heartbeat_fast_single.ogg', 0, 0.42, 0.05, 0.6)]], 0.65, 0.75, 0.05),
    'heal':    ([[L(QV, 'OGG/healing-spell.ogg')]], 2.4, 0.45, 0),
    'spell:ritual': ([[L(QV, 'OGG/dark-magic-curse.ogg')]], 3.0, 0.6, 0),
    'spell:seal':   ([[L(QV, 'OGG/holy-light-spell.ogg')]], 3.4, 0.55, 0),
    'purify':  ([[L(QV, 'OGG/magic-vanish-disappear.ogg')]], 2.2, 0.5, 0),
    'win':     ([[L(LO, 'OGG/ui/ui_confirm.ogg')]], 1.5, 0.5, 0),
    'death':   ([[L(LO, 'OGG/stingers/stinger_hit_low_02.ogg'), L(LO, 'OGG/presence/ear_ringing.ogg', delay=0.25, gain=0.5)]], 3.6, 0.7, 0),
}
CREDIT = {
    LO: 'Lo-Fi Horror SFX (The2000demon, CC0)',
    QV: 'Magic Sound Effects (Qvantor, made in Chisper, CC0)',
    SM: 'Action Game SFX Starter (sfxmint, CC0)',
}


def decode(path, start, dur):
    """파일을 모노 float32로 읽는다."""
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(start), '-i', path]
    if dur: cmd += ['-t', str(dur)]
    cmd += ['-ac', '1', '-ar', str(SR), '-f', 'f32le', '-']
    return np.frombuffer(subprocess.run(cmd, check=True, capture_output=True).stdout, dtype=np.float32)


def render(layers, packs, max_dur):
    parts = []
    for pack, rel, start, dur, delay, gain in layers:
        x = decode(os.path.join(packs[pack], rel), start, dur) * gain
        parts.append((int(delay * SR), x))
    n = max(off + len(x) for off, x in parts)
    y = np.zeros(n, dtype=np.float32)
    for off, x in parts: y[off:off + len(x)] += x
    # 꼬리: 20ms 창의 크기가 최고점보다 48dB 낮아지는 곳까지, 최대 길이 안에서
    win = int(0.02 * SR)
    env = np.sqrt(np.convolve(y * y, np.ones(win) / win, mode='same'))
    loud = np.nonzero(env > env.max() * 10 ** (-48 / 20))[0]
    end = min(len(y), int(max_dur * SR), (loud[-1] + win) if len(loud) else len(y))
    y = y[:end]
    # 끝을 줄여 끝낸다 (잘린 자리에서 딸깍 소리가 나지 않게)
    fade = min(int(0.25 * SR), max(1, int(len(y) * 0.3)))
    y[-fade:] *= np.linspace(1, 0, fade) ** 2
    y[:32] *= np.linspace(0, 1, 32)
    peak = np.abs(y).max()
    return y * (10 ** (-1 / 20) / peak) if peak > 0 else y


def encode(y, path):
    pcm = (np.clip(y, -1, 1) * 32767).astype('<i2').tobytes()
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f: tmp = f.name
    with wave.open(tmp, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-codec:a', 'libmp3lame', '-b:a', '64k', '-ac', '1', path], check=True)
    os.unlink(tmp)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--lofi', required=True); ap.add_argument('--qvantor', required=True); ap.add_argument('--sfxmint', required=True)
    a = ap.parse_args()
    packs = {LO: a.lofi, QV: a.qvantor, SM: a.sfxmint}
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.mp3'): os.unlink(os.path.join(OUT, f))
    defs, total = {}, 0
    for name, (variants, max_dur, gain, vary) in SOUNDS.items():
        files = []
        for i, layers in enumerate(variants):
            base = name.replace(':', '-') + (f'-{i + 1}' if len(variants) > 1 else '')
            rel = f'sfx/{base}.mp3'
            encode(render(layers, packs, max_dur), os.path.join(ROOT, rel))
            total += os.path.getsize(os.path.join(ROOT, rel))
            files.append(rel)
        used = sorted({CREDIT[l[0]] for v in variants for l in v})
        defs[name] = {'files': files, 'gain': gain, 'vary': vary, 'source': ' + '.join(used)}
        print(f'{name:14s} {len(files)}개  {", ".join(sorted({os.path.basename(l[1]) for v in variants for l in v}))}')
    lines = ['{', '  "_about": "효과음. tools/prep_sfx.py가 itch.io의 CC0 팩(The2000demon Lo-Fi Horror SFX, Qvantor Magic Sound Effects, sfxmint Action Game SFX Starter)에서 골라 만든다. gain: 게임 안 크기, vary: 칠 때마다 높낮이를 흔드는 폭",']
    items = list(defs.items())
    for k, (name, d) in enumerate(items):
        lines.append(f'  {json.dumps(name)}: {json.dumps(d, ensure_ascii=False)}' + (',' if k < len(items) - 1 else ''))
    lines.append('}')
    with open(os.path.join(ROOT, 'data', 'sfx.json'), 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    print(f'→ sfx/ {sum(len(d["files"]) for d in defs.values())}개 파일, {total // 1024}KB, data/sfx.json')


if __name__ == '__main__':
    sys.exit(main())
