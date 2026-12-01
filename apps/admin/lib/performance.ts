/**
 * Modo leve para aparelhos simples (ex.: Android de entrada com 4 GB ou menos).
 *
 * O painel usa vidro (backdrop-filter), brilhos com blur e entradas em cascata. Em GPUs de
 * entrada isso custa caro: um modal levava perto de 1 s para aparecer num Moto G8. No modo leve
 * (`<html data-perf="lite">`) o visual continua o mesmo, mas sem desfoque ao vivo e com
 * entradas curtas — ver `app/perf-lite.css`.
 *
 * Decisão no boot (antes da primeira pintura):
 * 1. Preferência salva em `luminix:perf` ("lite" | "full") vence tudo.
 * 2. Pouca memória (`navigator.deviceMemory <= 4`, informado pelo Chrome no Android) → leve.
 *    Núcleos não entram: o Safari do iPhone mascara esse número e o iPhone não precisa do leve.
 * 3. Depois de carregar, uma amostra de ~40 quadros: se o aparelho não sustenta ~40 fps, liga o
 *    leve e lembra para as próximas visitas.
 */
export const perfStorageKey = 'luminix:perf'

export const perfBootScript = `(function(){try{var root=document.documentElement;var saved=localStorage.getItem('${perfStorageKey}');if(saved==='lite'||saved==='full'){root.dataset.perf=saved;return}var n=navigator;var low=n.deviceMemory&&n.deviceMemory<=4;if(low){root.dataset.perf='lite';return}root.dataset.perf='full';var probe=function(){var times=[];var last=0;var step=function(t){if(last)times.push(t-last);last=t;if(times.length<40)return requestAnimationFrame(step);times.sort(function(a,b){return a-b});var median=times[20];if(median>25&&document.visibilityState==='visible'){root.dataset.perf='lite';try{localStorage.setItem('${perfStorageKey}','lite')}catch(e){}}};requestAnimationFrame(step)};if(document.readyState==='complete')setTimeout(probe,600);else addEventListener('load',function(){setTimeout(probe,600)},{once:true})}catch(e){}})()`

/** Lite mode is on (set by the boot script). Safe on the server: returns false there. */
export function isPerfLite() {
  return typeof document !== 'undefined' && document.documentElement.dataset.perf === 'lite'
}

/** Changes the mode now and remembers it on this device ("auto" goes back to detection). */
export function setPerfMode(mode: 'lite' | 'full' | 'auto') {
  try {
    if (mode === 'auto') localStorage.removeItem(perfStorageKey)
    else localStorage.setItem(perfStorageKey, mode)
  } catch {
    // Storage blocked (private mode): the choice lasts for this visit only.
  }
  document.documentElement.dataset.perf = mode === 'auto' ? 'full' : mode
}
