/** Minimal IPv4 helpers for demux (dest IP → owner). */

export function parseDestIp(packet) {
  if (!(packet instanceof Uint8Array) || packet.byteLength < 20) return null;
  const vihl = packet[0];
  if ((vihl >> 4) !== 4) return null;
  return `${packet[16]}.${packet[17]}.${packet[18]}.${packet[19]}`;
}

export function parseSrcIp(packet) {
  if (!(packet instanceof Uint8Array) || packet.byteLength < 20) return null;
  const vihl = packet[0];
  if ((vihl >> 4) !== 4) return null;
  return `${packet[12]}.${packet[13]}.${packet[14]}.${packet[15]}`;
}

/** Build a minimal IPv4 UDP-ish packet for smoke tests (not checksum-correct for real stacks). */
export function craftIpv4({ src, dst, payload = new Uint8Array(0), proto = 253 }) {
  const srcParts = src.split(".").map(Number);
  const dstParts = dst.split(".").map(Number);
  const headerLen = 20;
  const total = headerLen + payload.byteLength;
  const pkt = new Uint8Array(total);
  pkt[0] = 0x45; // v4, ihl=5
  pkt[1] = 0;
  pkt[2] = (total >> 8) & 0xff;
  pkt[3] = total & 0xff;
  pkt[8] = 64; // ttl
  pkt[9] = proto;
  pkt[12] = srcParts[0];
  pkt[13] = srcParts[1];
  pkt[14] = srcParts[2];
  pkt[15] = srcParts[3];
  pkt[16] = dstParts[0];
  pkt[17] = dstParts[1];
  pkt[18] = dstParts[2];
  pkt[19] = dstParts[3];
  pkt.set(payload, headerLen);
  return pkt;
}

export function ipToInt(ip) {
  const p = ip.split(".").map(Number);
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

export function intToIp(n) {
  return `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
}
