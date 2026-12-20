/**
 * 프로필 사진 검사(LIVE-PLAN 7절). 참고 구현 server/readImage.ts를 그대로 옮기고, 아래 readPhoto에 256px 규칙만 더했다.
 * 올린 파일이 우리 화면이 만드는 WebP나 JPG인지 바이트로 확인한다. 파일 이름과 브라우저가 보낸 종류는 보지 않는다.
 * 파일에 적힌 길이는 모두 실제 길이와 견주고 앞으로만 읽어서, 속인 파일에도 멈추거나 오래 걸리지 않는다.
 */

/** 저장하는 사진의 가로·세로(화면 lib/photo.ts가 사용자가 고른 부분을 잘라 만드는 크기) */
export const PHOTO_SIZE = 256;
/** 저장하는 사진의 최대 바이트(profile_photo 표의 제약과 같다) */
export const PHOTO_MAX_BYTES = 204_800;

export type PhotoType = 'image/jpeg' | 'image/webp';
export interface Photo {
  bytes: Buffer;
  contentType: PhotoType;
}

const DATA_URL = /^data:image\/(jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

/** 'data:image/(jpeg|webp);base64,...'를 풀어 검사한다. 256×256 JPEG·WebP, 200KB 이하가 아니면 null */
export function readPhoto(dataUrl: string): Photo | null {
  const match = DATA_URL.exec(dataUrl);
  if (!match || match[2]!.length % 4 !== 0) return null;
  // 풀기 전에 길이로 먼저 거른다(base64 네 글자 = 세 바이트).
  if ((match[2]!.length / 4) * 3 > PHOTO_MAX_BYTES + 2) return null;
  const bytes = Buffer.from(match[2]!, 'base64');
  if (bytes.length === 0 || bytes.length > PHOTO_MAX_BYTES) return null;
  const image = readImage(bytes);
  if (!image || image.width !== PHOTO_SIZE || image.height !== PHOTO_SIZE) return null;
  // 종류는 dataURL의 글자가 아니라 바이트로 정한다.
  if (image.type === 'webp') return { bytes, contentType: 'image/webp' };
  return { bytes: stripJpgMeta(bytes), contentType: 'image/jpeg' };
}

/**
 * JPEG에서 EXIF(위치 등)·XMP·ICC 같은 APP1~APP15 구역과 주석(COM) 구역을 빼고 다시 잇는다(SECURITY-REVIEW L7).
 * APP0(JFIF)과 그림에 필요한 구역은 그대로 둔다. 화면은 canvas로 다시 그려 EXIF가 없지만, API를 직접 부르면 들어올 수 있다.
 * readImage가 구조를 확인한 바이트만 받는다(readJpg와 같은 순서로 걷는다).
 */
function stripJpgMeta(bytes: Buffer): Buffer {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 2;
  const kept: Buffer[] = [bytes.subarray(0, 2)];
  for (let at = 2; at < end; ) {
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1; // 구역 사이를 채운 FF는 버린다.
      continue;
    }
    const next = at + 2 + view.getUint16(at + 2);
    const stop = marker === SCAN ? skipScan(view, next, end) : next;
    if (!isMeta(marker)) kept.push(bytes.subarray(at, stop));
    at = stop;
  }
  kept.push(bytes.subarray(end));
  return Buffer.concat(kept);
}

/** 저장하지 않는 구역: APP1~APP15와 주석(COM) */
const isMeta = (marker: number): boolean => marker === 0xfe || (marker >= 0xe1 && marker <= 0xef);

// ── 아래는 참고 구현 readImage.ts 그대로 ─────────────────────────

/** 가로와 세로, 전체 화소. 작은 파일이 수억 화소로 펼쳐져 보는 사람의 브라우저가 멈추는 일을 막는다. */
const MAX = { width: 1600, height: 16_000, pixels: 12_000_000 };
/**
 * 화소 수에 비해 큰 파일. 우리 화면이 만드는 것은 화소당 몇 바이트를 넘지 않는다. 머리(색 정보, EXIF)에 64KB, 화소마다 4바이트까지 받는다.
 * 1×1 화소의 JPG에 APP 구역만 2MB 채우면 읽을 때마다 2MB가 오가서, 읽기 한도를 헛되이 쓰게 하는 데 쓸 수 있다.
 */
const BUDGET = { head: 65_536, perPixel: 4 };

interface Size {
  width: number;
  height: number;
}
export interface Image extends Size {
  type: 'webp' | 'jpg';
}

export function readImage(bytes: Uint8Array): Image | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const webp = readWebp(view);
  const size = webp ?? readJpg(view);
  if (!size) return null;
  const { width, height } = size;
  if (width < 1 || width > MAX.width || height < 1 || height > MAX.height || width * height > MAX.pixels) return null;
  if (bytes.length > BUDGET.head + width * height * BUDGET.perPixel) return null;
  return { type: webp ? 'webp' : 'jpg', width, height };
}

const nameAt = (view: DataView, at: number): string =>
  String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));

const uint24 = (view: DataView, at: number): number => view.getUint16(at, true) + view.getUint8(at + 2) * 2 ** 16;

/** VP8X에 적힌 표시 가운데 받는 것. 색 정보와 투명이다. 움직임, EXIF, XMP는 받지 않는다. */
const ALLOWED_FLAGS = 0x20 | 0x10;

/** 이름(4), 크기(4), 내용으로 된 덩어리가 파일 끝까지 빈틈없이 이어져야 한다. 아는 덩어리만 받는다. */
function readWebp(view: DataView): Size | null {
  const end = view.byteLength;
  if (end < 20 || nameAt(view, 0) !== 'RIFF' || nameAt(view, 8) !== 'WEBP' || view.getUint32(4, true) + 8 !== end) return null;
  let canvas: Size | null = null;
  let image: Size | null = null;
  for (let at = 12; at < end; ) {
    if (end - at < 8) return null;
    const name = nameAt(view, at);
    const size = view.getUint32(at + 4, true);
    const data = at + 8;
    const next = data + size + (size % 2);
    if (next > end) return null;
    if (name === 'VP8X' && at === 12 && size === 10) {
      if (view.getUint8(data) & ~ALLOWED_FLAGS) return null;
      canvas = { width: uint24(view, data + 4) + 1, height: uint24(view, data + 7) + 1 };
    } else if ((name === 'VP8 ' || name === 'VP8L') && !image && (canvas || at === 12)) {
      image = name === 'VP8 ' ? readVp8(view, data, size) : readVp8l(view, data, size);
      if (!image) return null;
    } else if (!canvas || image || (name !== 'ICCP' && name !== 'ALPH')) {
      return null;
    }
    at = next;
  }
  if (image && canvas && (image.width !== canvas.width || image.height !== canvas.height)) return null;
  return image;
}

function readVp8(view: DataView, at: number, size: number): Size | null {
  if (size < 10) return null;
  const tag = uint24(view, at);
  const isShownKeyFrame = (tag & 1) === 0 && (tag & 0x10) !== 0;
  if (!isShownKeyFrame || tag >>> 5 > size - 10 || uint24(view, at + 3) !== 0x2a019d) return null;
  // 위의 두 비트는 보여 줄 때의 배율이라 크기가 아니다.
  return { width: view.getUint16(at + 6, true) & 0x3fff, height: view.getUint16(at + 8, true) & 0x3fff };
}

function readVp8l(view: DataView, at: number, size: number): Size | null {
  if (size < 5 || view.getUint8(at) !== 0x2f) return null;
  const bits = view.getUint32(at + 1, true);
  if (bits >>> 29 !== 0) return null;
  return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
}

/** 브라우저가 여는 JPG의 크기 구역. 8비트의 보통(C0, C1)과 점점 선명해지는 것(C2)이다. */
const FRAMES = [0xc0, 0xc1, 0xc2];
const SCAN = 0xda;
/**
 * 그 밖에 받는 구역: DHT, DQT, DRI, 주석, APP0~15. 크기를 나중에 바꾸는 DNL(DC)은 받지 않는다.
 * APP1(EXIF)은 받는다. 맥의 이미지 엔진은 새로 만든 JPG에도 화소 크기를 적은 EXIF를 넣는다.
 */
const isPlain = (marker: number): boolean => [0xc4, 0xdb, 0xdd, 0xfe].includes(marker) || (marker >= 0xe0 && marker <= 0xef);

/** FF와 종류(1), 길이(2), 내용으로 된 구역이 이어지고, 끝 표시(FF D9)가 파일의 끝이어야 한다. */
function readJpg(view: DataView): Size | null {
  const end = view.byteLength - 2;
  if (end < 2 || view.getUint16(0) !== 0xffd8 || view.getUint16(end) !== 0xffd9) return null;
  let size: Size | null = null;
  let hasScan = false;
  // 끝 표시의 FF보다 앞만 읽는다. 아래에서 읽는 자리는 모두 파일 안이다.
  for (let at = 2; at < end; ) {
    if (view.getUint8(at) !== 0xff) return null;
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1; // 구역 사이를 채운 FF
      continue;
    }
    const next = at + 2 + view.getUint16(at + 2);
    if (next < at + 4 || next > end) return null;
    if (FRAMES.includes(marker)) {
      if (size) return null;
      size = readFrame(view, at + 4, next);
      if (!size) return null;
    } else if (marker === SCAN) {
      if (!size) return null;
      hasScan = true;
    } else if (!isPlain(marker)) {
      return null;
    }
    at = marker === SCAN ? skipScan(view, next, end) : next;
  }
  return hasScan ? size : null;
}

function readFrame(view: DataView, at: number, next: number): Size | null {
  if (next - at < 6) return null;
  const parts = view.getUint8(at + 5);
  if (view.getUint8(at) !== 8 || (parts !== 1 && parts !== 3) || next - at !== 6 + parts * 3) return null;
  return { width: view.getUint16(at + 3), height: view.getUint16(at + 1) };
}

/** 그림의 내용은 길이가 적혀 있지 않다. 내용 속의 FF 00과 재시작 표시(D0~D7)를 지나 다음 구역을 찾는다. */
function skipScan(view: DataView, start: number, end: number): number {
  let at = start;
  while (at < end) {
    if (view.getUint8(at) !== 0xff) {
      at += 1;
      continue;
    }
    const marker = view.getUint8(at + 1);
    if (marker !== 0 && (marker < 0xd0 || marker > 0xd7)) return at;
    at += 2;
  }
  return at;
}
