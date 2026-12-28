"""Bounded trajectory diagnostics and representative frames. No independent resampling of frames."""
import math


def effective_size(series):
    """Per-column ESS via paired, initial-positive autocorrelations, clipped at n."""
    import numpy as np
    x=np.asarray(series,dtype=float)
    n,k=x.shape
    result=[None]*k
    if n<8:
        return result
    for first in range(0,k,32):
        y=x[:,first:first+32]
        y=y-y.mean(0)
        fft=np.fft.rfft(y,n=2*n,axis=0)
        ac=np.fft.irfft(fft*fft.conj(),n=2*n,axis=0)[:n]
        for j in range(ac.shape[1]):
            if ac[0,j]<1.e-14*n:
                continue
            rho=ac[:,j]/ac[0,j]
            total=0.
            for a,b in zip(rho[1:n//2:2],rho[2:n//2+1:2]):
                if a+b<=0:
                    break
                total+=float(a+b)
            result[first+j]=n/(1+2*total)
    return result


def split_rhat(series):
    """Classical split R-hat. Unavailable for constant within-chain traces."""
    import numpy as np
    x=np.asarray(series,dtype=float)
    runs,n,k=x.shape
    half=n//2
    if runs<2 or half<4:
        return [None]*k
    parts=np.concatenate((x[:,:half],x[:,-half:]),axis=0)
    within=parts.var(1,ddof=1).mean(0)
    between=parts.mean(1).var(0,ddof=1)
    return [math.sqrt((half-1)/half+b/w) if w>1e-14 else None for w,b in zip(within,between)]


def diagnostic(series):
    import numpy as np
    x=np.asarray(series,dtype=float)
    h=x.shape[1]//2
    return dict(ess=[effective_size(run) for run in x],rhat=split_rhat(x),
        drift=(x[:,-h:].mean(1)-x[:,:h].mean(1)).tolist() if h else [])


def cluster_frames(points,runs,times,k):
    """Farthest-first seeds, Lloyd refinement and one real frame nearest each centroid."""
    import numpy as np
    total=len(runs)*len(times)
    if not 1<=k<=min(12,total):
        raise ValueError('Choose 1 to 12 clusters, no more than the samples available.')
    x=np.asarray(points,dtype=float).reshape(total,-1)
    sites=x.shape[1]//3
    def d2(center):
        delta=x-center
        return np.einsum('ij,ij->i',delta,delta)/sites
    centers=[x[int(d2(x.mean(0)).argmin())]]
    nearest=d2(centers[0])
    while len(centers)<k and nearest.max()>1e-12:
        centers.append(x[int(nearest.argmax())])
        nearest=np.minimum(nearest,d2(centers[-1]))
    previous=None
    for _ in range(30):
        labels=np.argmin([d2(c) for c in centers],0)
        if np.array_equal(labels,previous):
            break
        previous=labels
        centers=[x[labels==j].mean(0) for j in np.unique(labels)]
    labels,ids=np.unique(labels,return_inverse=True)
    ids=ids.reshape(-1)
    entries=[]
    for j in range(len(labels)):
        subset=np.flatnonzero(ids==j)
        distances=d2(x[subset].mean(0))[subset]
        i=int(subset[distances.argmin()])
        rep,pos=divmod(i,len(times))
        entries.append(dict(cluster=j+1,count=len(subset),replica=runs[rep],timePs=times[pos],
            spreadA=math.sqrt(float(distances.mean())),counts=np.bincount(subset//len(times),minlength=len(runs)).tolist()))
    return dict(requested=k,samples=total,groups=entries,membership=(ids+1).reshape(len(runs),len(times)).tolist())


class Samples:
    # Diagnostics never change the occupancy or RMSF sample set. Regular
    # thinning bounds diagnostics memory independently of trajectory duration.
    def __init__(self,data):
        import numpy as np
        self.runs=data['runs']
        times=range(*data['times'])
        self.k=data['params'].get('clusters',0)
        n=len(times)
        nr=len(self.runs)
        size=len(data['rows'])
        self.stride=max(1,math.ceil(n/8192),math.ceil(n*nr*size/2_000_000))
        self.times=list(times[::self.stride])
        self.xyz=np.empty((nr,len(self.times),size,3))
        self.hit=np.empty(self.xyz.shape[:3],dtype=bool) if data['partner'] else None
        self.groups=[np.array(group) for group in data.get('groups',[])]
        self.boxes=self.separated=0

    def add(self,run,i,positions,hits,raw,box):
        import numpy as np
        if i%self.stride:
            return
        key=(run,i//self.stride)
        self.xyz[key]=positions
        if self.hit is not None:
            self.hit[key]=hits
        if box is not None and len(self.groups)>1:
            # A fractional center spread over half a cell is a caution only.
            centers=np.asarray([raw[g].mean(0) for g in self.groups])
            self.boxes+=1
            if np.any(np.ptp(centers@np.linalg.inv(box*10.),axis=0)>.5):
                self.separated+=1

    def report(self,ref,warnings):
        import numpy as np
        displacements=np.linalg.norm(self.xyz-ref,axis=-1)
        if self.stride>1:
            warnings.append(f'Diagnostics and clustering use every {self.stride}th sampled frame. RMSF and contacts use all requested samples.')
        if len(self.times)<8:
            warnings.append('Fewer than eight diagnostic frames per replica. ESS and split R-hat are unavailable.')
        if self.separated:
            warnings.append(f'Chain centers span more than half a periodic cell in {self.separated}/{self.boxes} inspected frames. Check imaging before interpreting contacts or fits.')
        if not self.boxes and len(self.groups)>1:
            warnings.append('No periodic box data for the chain separation check.')
        out=dict(every=self.stride,times=self.times,boxes=self.boxes,separated=self.separated,
                 motion=diagnostic(displacements),contacts=diagnostic(self.hit*100.) if self.hit is not None else None)
        for name,quality,values in [('Cα displacement',out['motion'],displacements),
                                     ('Contact',out['contacts'],self.hit)]:
            if quality is None or len(self.runs)<2 or len(self.times)<8:
                continue
            high=sum(v is not None and v>1.1 for v in quality['rhat'])
            if high:
                warnings.append(f'{name} split R-hat exceeds 1.1 at {high} sites. Inspect replica and time-block differences.')
            spread=np.ptp(values.mean(1),axis=0)
            discordant=sum(v is None and d>1.e-6 for v,d in zip(quality['rhat'],spread))
            if discordant:
                warnings.append(f'{name} differs across replicas at {discordant} sites with undefined split R-hat. Inspect constant traces.')
        if self.k:
            out['clusters']=cluster_frames(self.xyz,self.runs,self.times,self.k)
            if len(out['clusters']['groups'])<self.k:
                warnings.append('Fewer distinct clusters than requested. Empty or duplicate groups were removed.')
        return out
