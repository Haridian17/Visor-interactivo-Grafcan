
export function setupLogo({
  mapTargetId = 'map',
  src,
  alt = 'Logo',
  href = null,
  position = 'bottom-right', 
  width = 120,
  height = null,
  opacity = 1,
  margin = 12,
} = {}) {
  if (!src) return;

  const host = document.getElementById(mapTargetId) || document.body;


  if (getComputedStyle(host).position === 'static') {
    host.style.position = 'relative';
  }

  const wrap = href ? document.createElement('a') : document.createElement('div');
  if (href) { wrap.href = href; wrap.target = '_blank'; wrap.rel = 'noopener'; }
  else { wrap.style.pointerEvents = 'none'; } 


  wrap.style.position = 'absolute';
  wrap.style.bottom = `${margin}px`;
  if (position === 'bottom-center' || position === 'bc') {
    wrap.style.left = '50%';
    wrap.style.transform = 'translateX(-50%)';
  } else { 
    wrap.style.right = `${margin}px`;
  }
  wrap.style.zIndex = 20; 
  const img = document.createElement('img');
  img.src = src;
  img.alt = alt;
  img.style.display = 'block';
  if (width != null) img.style.width = (typeof width === 'number') ? `${width}px` : String(width);
  if (height != null) img.style.height = (typeof height === 'number') ? `${height}px` : String(height);
  img.style.opacity = String(opacity);
  img.draggable = false;

  wrap.appendChild(img);
  host.appendChild(wrap);
}
