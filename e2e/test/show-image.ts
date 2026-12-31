import type { TestContext } from 'node:test';
import { gunzipSync } from 'node:zlib';

import { exactJson } from '../../scripts/release/exact-json.ts';
import { jsonAt } from '../../scripts/release/json-at.ts';
import type { Registry } from '../../scripts/release/open-registry.ts';
import { readLayer } from '../../scripts/release/read-layer.ts';

const refusalOf = (read: () => unknown): string => {
  try {
    read();
    return 'is read';
  } catch (error) {
    return String(error);
  }
};

// Says all that Docker wrote of an image which is refused: the signer stops at the first thing that it
// does not know, and there may be more. The layers are those from the highest down that the files of the
// relay can be in. The image holds no secret.
export const showImage = async (
  t: TestContext,
  image: Registry,
  manifest: Uint8Array,
): Promise<void> => {
  const text = Buffer.from(manifest).toString();
  const parts: unknown = JSON.parse(text);
  const config = await image.blob(String(jsonAt(parts, 'config', 'digest')));
  t.diagnostic(`manifest: ${JSON.stringify(text)}`);
  t.diagnostic(`config: ${JSON.stringify(Buffer.from(config).toString())}`);
  t.diagnostic(`the config ${refusalOf(() => exactJson(config, 'It'))}`);
  const layers = jsonAt(parts, 'layers');
  const highest = Array.isArray(layers) ? layers.slice(-3).toReversed() : [];
  const packed = await Promise.all(
    highest.map((layer) => image.blob(String(jsonAt(layer, 'digest')))),
  );
  for (const layer of packed) {
    const bytes = layer[0] === 0x1f && layer[1] === 0x8b ? gunzipSync(layer) : layer;
    const start = Buffer.from(bytes.subarray(0, 512)).toString('base64');
    t.diagnostic(`a layer ${refusalOf(() => readLayer(bytes))}, and starts with ${start}`);
  }
};
