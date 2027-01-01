# Cartoon navigation on the reference laptop

Designer 0.37.0 · Windows 11 Home 10.0.26300 · Electron 42.11.18 · December 30, 2026 (local)

## Scope

This test measures opening a synthetic structure and rendering a rotating model in the real Designer viewport. The application ran in a hidden window with a temporary profile. Chromium throttled hidden-window animation callbacks to about one per second in a preliminary run. The timed test therefore advances the orbit directly and waits for GPU readback after every frame. **Visible navigation at 30 frames/s still needs an interactive test.** Display refresh, pointer handling and OS presentation are outside this measurement.

## Results

Each value is the median of three fresh processes. Parentheses give the minimum and maximum. All six trials retained a working GPU context, passed the image check and reported zero WebGL errors.

| Atoms | Residues | Open, seconds | First frame, seconds | Peak renderer MiB | Orbit frames rendered per second |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10,000 | 2,000 | 0.50 (0.41–0.62) | 0.58 (0.48–0.71) | 218 (214–226) | 904 (681–935) |
| 99,999 | 20,000 | 2.67 (2.52–2.86) | 3.23 (3.00–3.39) | 470 (468–492) | 305 (297–323) |

The larger model took about three seconds to reach its first rendered frame. Both workloads sustained more than 30 synchronized renders per second under this specific workload. For interactive acceptance, repeat the orbit in a visible window with the pointer, track displayed frame intervals and check input responsiveness during load.

## Setup and interpretation

- The computer had an Intel Core i5-9300H at 2.40 GHz and 15.87 GiB of visible system RAM. WebGL reported a GeForce GTX 1650 using ANGLE and Direct3D 11. The test used hardware rendering.
- Each process opened the default workspace in a 1366 × 768 window. The cartoon canvas was 818 × 548 physical pixels at 100% scale. At the final camera angle the 10,000-atom scene rendered 334,520–337,792 triangles in 10–12 draw calls. The 99,999-atom scene rendered 1,278,072 triangles in 102 calls using Designer's automatic reduction in ribbon detail.
- Each PDB contained 10 or 100 translated, idealized 200-residue helices. Every helix contained 199 alanines and a terminal glycine, except the last helix of the large file, which contained one additional glycine in place of alanine. This fits the five-digit decimal PDB serial limit. The test measures a regular synthetic layout. Dense biological assemblies, labels, molecular surfaces and trajectories need separate checks.
- Open time starts with an in-memory PDB supplied to the desktop file-opening routine. It includes parsing, project construction and the initial interface update. The first-frame column also includes rendering and waiting for a pixel read. Process launch, file selection, fixture generation and disk reads are outside the timer.
- Peak memory is the Windows renderer process's high-water working set across the whole trial. It includes the initial workspace and the input. GPU memory and other Electron processes are excluded.
- After 12 warm-up frames the camera advances by 0.012 radians per step for at least five seconds. Each step redraws the full viewport and reads one pixel. A final image check requires visible geometry, a live context and no WebGL errors.

## Repeat from the Designer source directory

Use the existing Electron installation. Each run prints a JSON line beginning with `SCALE37`. No queue, remote account, outside data or published files are required.

```powershell
$env:PEPTIDE_STUDIO_OFFLINE = '1'
$electron = (Resolve-Path 'node_modules\electron\dist\electron.exe').Path
foreach ($trial in 1..3) {
  foreach ($size in '10k','100k') {
    $log = Join-Path $env:TEMP "ps37-scale-$trial-$size.log"
    $err = Join-Path $env:TEMP "ps37-scale-$trial-$size.err"
    $process = Start-Process -FilePath $electron -ArgumentList @(
      '.', '--proof', '--scale37', "--scale37-$size"
    ) -WindowStyle Hidden -PassThru -Wait -RedirectStandardOutput $log -RedirectStandardError $err
    if ($process.ExitCode) { throw (Get-Content -Raw -LiteralPath $err) }
    Get-Content -LiteralPath $log
  }
}
```
