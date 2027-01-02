// The protobuf wire format, as much of it as the speech service's messages use
// (https://protobuf.dev/programming-guides/encoding/)

const WireType = {
  VARINT: 0,
  FIXED64: 1,
  BYTES: 2,
  FIXED32: 5
} as const;
const WIRE_TYPES = 8;
const VARINT_BASE = 128;
const FIXED64_BYTES = 8;
const FIXED32_BYTES = 4;

type FieldValue = string | number | boolean | Uint8Array;
type EncodedField = readonly [id: number, value: FieldValue];

function encodeVarint(value: number) {
  const bytes: number[] = [];
  let rest = value;
  while (rest >= VARINT_BASE) {
    bytes.push((rest % VARINT_BASE) + VARINT_BASE);
    rest = Math.floor(rest / VARINT_BASE);
  }

  return [...bytes, rest];
}

function encodeField([id, value]: EncodedField) {
  const isVarint = typeof value === "number" || typeof value === "boolean";
  if (isVarint) {
    return [...encodeVarint(id * WIRE_TYPES + WireType.VARINT), ...encodeVarint(Number(value))];
  }

  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return [...encodeVarint(id * WIRE_TYPES + WireType.BYTES), ...encodeVarint(bytes.length), ...bytes];
}

export function encodeMessage(fields: readonly EncodedField[]) {
  return Uint8Array.from(fields.flatMap(encodeField));
}

/** Reads values one after the other; past the end it throws. */
function createWireReader(bytes: Uint8Array) {
  let position = 0;

  function take(size: number) {
    const start = position;
    position += size;

    if (position > bytes.length) {
      throw new RangeError("the message ends in the middle of a field");
    }

    return bytes.subarray(start, position);
  }

  function readVarint() {
    let value = 0;
    let scale = 1;
    for (;;) {
      const byte = take(1)[0] ?? 0;
      value += (byte % VARINT_BASE) * scale;

      if (byte < VARINT_BASE) {
        return value;
      }

      scale *= VARINT_BASE;
    }
  }

  // Fixed-width numbers (the word timings) are stepped over: nothing here reads them
  function readValue(wireType: number) {
    switch (wireType) {
      case WireType.VARINT:
        return readVarint();
      case WireType.BYTES:
        return take(readVarint());
      case WireType.FIXED64:
        return take(FIXED64_BYTES);
      case WireType.FIXED32:
        return take(FIXED32_BYTES);
      default:
        throw new RangeError(`unknown protobuf wire type ${wireType}`);
    }
  }

  return {
    isAtEnd: () => position >= bytes.length,
    readVarint,
    readValue
  };
}

/** A message that is not there reads as one without fields. */
export function decodeMessage(bytes: Uint8Array = new Uint8Array()) {
  const fields = new Map<number, number | Uint8Array>();
  const reader = createWireReader(bytes);
  while (!reader.isAtEnd()) {
    const tag = reader.readVarint();
    fields.set(Math.floor(tag / WIRE_TYPES), reader.readValue(tag % WIRE_TYPES));
  }

  return {
    number(id: number) {
      const value = fields.get(id);
      return typeof value === "number" ? value : undefined;
    },
    bytes(id: number) {
      const value = fields.get(id);
      return typeof value === "number" ? undefined : value;
    }
  };
}
