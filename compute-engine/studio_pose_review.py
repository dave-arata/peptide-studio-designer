"""Bounded pairwise comparisons for Designer's local Scheduler inspector."""
from hashlib import sha256
import math


def review(op,params):
    if type(params) is not dict or op not in ('poseCompare','shapeCompare'):
        raise ValueError('Choose a pose or shape comparison.')
    molecules={}
    hashes={}
    for key in ('reference','probe'):
        text=params.get(key)
        if type(text) is not str or not 0<len(text.encode())<=64000:
            raise ValueError('Choose one small V2000 MOL per side.')
        molecules[key]=text
        hashes[key]=sha256(text.encode()).hexdigest()
    if op=='poseCompare':
        from studio_pose_compare import compare
        result=compare(params)
    else:
        from studio_pose_shape import shape
        tolerance=params.get('tolerance')
        if set(params)!={'reference','probe','tolerance'} or type(tolerance) not in (float,int) or not math.isfinite(tolerance) or not 0.1<=tolerance<=5:
            raise ValueError('Set the center tolerance between 0.1 and 5 Å.')
        original=shape(dict(molecules,method='current',tolerance=tolerance))
        variants={'current':original}
        unavailable={}
        for method in ('shape','feature'):
            try:
                variants[method]=shape(dict(molecules,method=method,tolerance=tolerance))
            except (ValueError,RuntimeError,OverflowError) as e:
                unavailable[method]=str(e)[:350] or 'No fit returned.'
        result=dict(method='shapes',rdkit=original['rdkit'],variants=variants,
                    unavailable=unavailable,tolerance=tolerance)
    return dict(result,version='ps-pose-review/1',sha256=hashes)
