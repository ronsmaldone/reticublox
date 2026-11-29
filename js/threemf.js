// Reticublox — 3MF writer for multicolour prints: one object made of several parts (one per filament
// colour), each with its display colour. PrusaSlicer, Bambu Studio and OrcaSlicer load it as a single
// multi-part object whose parts can each be given a filament.
/* global JSZip */

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

/**
 * bodies: [{ name, color: '#rrggbb', mesh: { vertProperties, numProp, triVerts } }] (mm)
 * → Promise<Blob> of a .3mf file.
 */
export async function write3MF(title, bodies) {
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">');
  out.push(`<metadata name="Title">${esc(title)}</metadata><metadata name="Application">Reticublox</metadata>`);
  out.push('<resources><basematerials id="1">');
  for (const b of bodies) out.push(`<base name="${esc(b.name)}" displaycolor="${b.color.toUpperCase()}FF"/>`);
  out.push('</basematerials>');
  bodies.forEach((b, k) => {
    const { vertProperties: v, numProp: np, triVerts: t } = b.mesh;
    out.push(`<object id="${k + 2}" type="model" name="${esc(b.name)}" pid="1" pindex="${k}"><mesh><vertices>`);
    const vs = [];
    for (let i = 0; i < v.length; i += np) vs.push(`<vertex x="${+v[i].toFixed(4)}" y="${+v[i + 1].toFixed(4)}" z="${+v[i + 2].toFixed(4)}"/>`);
    out.push(vs.join(''), '</vertices><triangles>');
    const ts = [];
    for (let i = 0; i < t.length; i += 3) ts.push(`<triangle v1="${t[i]}" v2="${t[i + 1]}" v3="${t[i + 2]}"/>`);
    out.push(ts.join(''), '</triangles></mesh></object>');
  });
  const parent = bodies.length + 2;
  out.push(`<object id="${parent}" type="model" name="${esc(title)}"><components>`);
  bodies.forEach((b, k) => out.push(`<component objectid="${k + 2}"/>`));
  out.push(`</components></object></resources><build><item objectid="${parent}"/></build></model>`);
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>');
  zip.file('3D/3dmodel.model', out.join(''));
  return zip.generateAsync({ type: 'blob', mimeType: 'model/3mf', compression: 'DEFLATE' });
}
