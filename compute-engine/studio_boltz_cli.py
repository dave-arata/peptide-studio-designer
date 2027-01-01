"""Structure-only Boltz-2 job. Use the named runtime, not Scheduler's Python."""
from pathlib import Path
import importlib.metadata as metadata
import sys, os, hashlib, time, json
import argparse

WEIGHT_SHA='090e82ac8c92f5e943fa1b39e7410a44027bea7243c0bbb3caa67a77fc1428e1'
ENGINE='2.16.2'

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('source', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--accelerator', choices=['gpu','cpu'],default='cpu')
    p.add_argument('--potentials',action='store_true')
    p.add_argument('--seed',type=int,default=149)
    p.add_argument('--samples',type=int,default=1)
    p.add_argument('--offline',action='store_true')
    args=p.parse_args()
    if not 1<=args.seed<=2147483647 or not 1<=args.samples<=5: p.error('Invalid budget')
    if metadata.version('boltz-community')!=ENGINE: p.error('Expected boltz-community '+ENGINE)
    import torch
    if args.accelerator=='gpu' and not torch.cuda.is_available():p.error('No CUDA device in this runtime')
    import boltz.main as model
    cache=Path(os.environ.get('BOLTZ_CACHE',str(Path.home()/'.boltz'))).resolve()
    if args.offline:
        # The release CLI downloads affinity weights even for structure-only jobs.
        # With a staged offline cache only validate the resources actually used.
        def check_cache(path):
            if Path(path).resolve()!=cache or not (cache/'mols').is_dir(): raise RuntimeError('Missing molecule cache')
            with (cache/'boltz2_conf.ckpt').open('rb') as f:
                if hashlib.file_digest(f,'sha256').hexdigest()!=WEIGHT_SHA:raise RuntimeError('Incorrect weights')
        model.download_boltz2=check_cache
    argv=['predict',str(args.source),'--out_dir',str(args.output),'--cache',str(cache),
          '--model','boltz2','--accelerator',args.accelerator,'--devices','1','--no_kernels',
          '--seed',str(args.seed),'--diffusion_samples',str(args.samples),'--max_parallel_samples','1',
          '--recycling_steps','3','--sampling_steps','200','--num_workers','0','--preprocessing-threads','1',
          '--output_format','mmcif']
    if args.potentials:argv+=['--use_potentials']
    print('Runtime',ENGINE,torch.__version__,args.accelerator,'seed',args.seed,'potentials',args.potentials,flush=True)
    start=time.monotonic()
    model.cli.main(args=argv,prog_name='boltz',standalone_mode=False)
    print('Elapsed',round(time.monotonic()-start,3),flush=True)

if __name__=='__main__':
    main()
