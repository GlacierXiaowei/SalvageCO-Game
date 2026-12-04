export function previewParams(search?: string): URLSearchParams {
  const params = new URLSearchParams(search);
  if (!params.has('room-lab') && !params.has('gallery')) {
    if (params.has('combat-lab')) params.set('room-lab', 'combat');
    else if (params.has('monster-lab')) params.set('room-lab', 'monsters');
    else if (params.has('container-lab')) params.set('room-lab', 'containers');
    else if (params.has('render-lab')) params.set('gallery', '');
  }
  return params;
}
