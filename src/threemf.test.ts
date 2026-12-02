import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js';
import { build3mf, model3mfXml, modelFileName, type Part3mf } from './threemf';

// One triangle with a texture coordinate per vertex.
const triangle: Part3mf = {
  name: 'torso',
  vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0],
  triangles: [0, 1, 2],
  uvs: [0, 0, 1, 0, 0, 1],
  texturePng: new Uint8Array([137, 80, 78, 71]),
};

describe('model3mfXml', () => {
  it('scales vertices into millimetres', () => {
    const xml = model3mfXml([triangle], 50);
    expect(xml).toContain('<vertex x="50" y="0" z="0"/>');
    expect(xml).toContain('<vertex x="0" y="50" z="0"/>');
  });

  it('writes one object with a triangle that uses the part texture', () => {
    const xml = model3mfXml([triangle]);
    expect(xml).toContain('<object id="3" type="model" name="torso">');
    expect(xml).toContain('<triangle v1="0" v2="1" v3="2" pid="2" p1="0" p2="1" p3="2"/>');
    expect(xml).toContain('<m:texture2dgroup id="2" texid="1">');
    expect(xml).toContain('<m:texture2d id="1" path="/3D/Textures/torso.png" contenttype="image/png"');
  });

  it('flips v to the top-left origin used by 3MF', () => {
    const xml = model3mfXml([triangle]);
    expect(xml).toContain('<m:tex2coord u="0" v="1"/>');
    expect(xml).toContain('<m:tex2coord u="0" v="0"/>');
  });

  it('gives each part its own object and build item', () => {
    const xml = model3mfXml([triangle, { ...triangle, name: 'left-sleeve' }]);
    expect(xml).toContain('<object id="3"');
    expect(xml).toContain('<object id="6"');
    expect(xml).toContain('<item objectid="3"/>');
    expect(xml).toContain('<item objectid="6"/>');
  });

  it('refuses a part whose UV count does not match its vertices', () => {
    expect(() => model3mfXml([{ ...triangle, uvs: [0, 0] }])).toThrow(/uvs/);
  });
});

describe('build3mf', () => {
  it('packs the model and the textures into a zip with the 3MF layout', () => {
    const files = unzipSync(build3mf([triangle]));
    expect(Object.keys(files).sort()).toEqual(
      ['3D/3dmodel.model', '3D/Textures/torso.png', '[Content_Types].xml', '_rels/.rels'].sort(),
    );
    expect(strFromU8(files['3D/3dmodel.model'] ?? new Uint8Array())).toContain('<model unit="millimeter"');
    expect(files['3D/Textures/torso.png']).toEqual(triangle.texturePng);
    expect(strFromU8(files['_rels/.rels'] ?? new Uint8Array())).toContain('Target="/3D/3dmodel.model"');
    expect(strFromU8(files['[Content_Types].xml'] ?? new Uint8Array())).toContain('Extension="png"');
  });
});

describe('modelFileName', () => {
  it('names a model with the local time and the 3mf extension', () => {
    expect(modelFileName(new Date(2026, 11, 2, 9, 5, 7))).toBe('sweater-model-20261202-090507.3mf');
  });
});
