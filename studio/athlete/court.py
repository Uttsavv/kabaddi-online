"""Rebuild v9 and v10, or pass --roster for v11 and v12. See art/ANATOMY.md for prerequisites."""
import json
import os
from pathlib import Path
from subprocess import run
import sys
from tempfile import TemporaryDirectory
from shutil import copyfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RIG = 'raid/assets/athlete.glb'
BONES = ['pelvis','spine_01','spine_02','spine_03','neck_01','Head']
BONES += [f'{bone}_{s}' for s in 'lr' for bone in
          ('clavicle','upperarm','lowerarm','hand','thigh','calf','foot','ball')]


def cook(work, assets, roster=False):
    blender = os.environ.get('BLENDER', 'blender')
    baku = os.environ.get('BA', 'ba')
    cache = Path(os.environ.get('KABADDI_CACHE', Path.home()/'.cache/kabaddi'))
    mh = cache/'ara3d-data-1.3.0/package/assets'
    if not (mh/'catalog.json').exists():
        raise SystemExit('Run npm run build:athlete to cache ara3d-data first.')

    def execute(*cmd, **env):
        run(cmd, check=True, cwd=ROOT, env={**os.environ, **env})

    def blend(script, path, *args):
        execute(blender, '-b', '-t', '4', '--python-exit-code', '1', '-P', script, '--', path, *args)

    def ba(script, blend, work):
        session = f'kabaddi-{Path(script).stem}-{os.getpid()}'
        params = json.dumps(dict(blend=str(ROOT/blend), work=str(work)))
        try:
            execute(baku, '--session', session, 'script', script, '--root', str(work),
                    '--timeout_ms', '3600000', '--params', params)
        finally:
            run([baku, '--session', session, 'session.shutdown'], cwd=ROOT)

    def python(script, cfg, **env):
        execute(sys.executable, HERE/script, json.dumps(cfg), **env)

    kit = json.loads((HERE/'kit.json').read_text())
    python('build.py', dict(kit, muscle=.96, weight=.48, proportions=.68,
                            out=str(work/'mh')), MH_DATA=str(mh))
    poses = str(work/'poses.json')
    execute('node', HERE/'poses.mjs', poses, RIG, 'studio/mocap/kabaddi_mocap.glb',
            'studio/clips/kabaddi_moves.glb', POSE_BONES=json.dumps(BONES), POSE_PER_CLIP='2')
    base = json.loads((HERE/'mhr.json').read_text())
    model = 'roster' if roster else 'court'
    options = ['--roster'] if roster else []
    for lod, name in [(2,model+'-detail'),(3,model)]:
        stem = str(work/name)
        python('mhr_body.py', dict(base, lod=lod, assets=str(assets), out=stem, rig=RIG, poses=poses))
        python('skin_bake.py', dict(mhr=stem+'.json', mh=str(work/'mh.json'), size=1024, surface=stem+'.npz'))
        execute(sys.executable, HERE/'court_texture.py', stem, *options, *(['--phone'] if lod==3 else []))
        blend('art/court.py', stem, *options)
        execute('node', HERE/'run.mjs', stem+'-kit.json', stem+'.glb')
    if not roster:
        blend('art/court_scene.py', work/'court-detail.glb')
    for name in (model+'.glb',model+'-detail.glb'):
        copyfile(work/name, HERE/name)
    if roster:
        execute('node','art/lineup.mjs',work)
        execute(sys.executable,'art/lineup_maps.py',work)
        blend('art/lineup.py',work)
        ba('art/turntable.ba.js', 'art/Roster.blend', work)
        ba('art/review_face.ba.js', 'art/Roster.blend', work)
        for view in ('faces','lineup','shoes','profile','expressions','kit','Hawks','Cobras'):
            copyfile(work/(view+'.png'), ROOT/'art'/('Roster-'+view+'.png'))


if __name__ == '__main__':
    with TemporaryDirectory() as folder:
        cook(Path(folder), Path(sys.argv[1]).resolve(), '--roster' in sys.argv[2:])
