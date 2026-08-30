<?php
declare(strict_types=1);

final class GoetheCborDecoder
{
    private string $data;
    private int $offset = 0;
    private int $length;

    public function __construct(string $data)
    {
        $this->data = $data;
        $this->length = strlen($data);
    }

    public function decode(): mixed
    {
        return $this->readItem();
    }

    public function offset(): int
    {
        return $this->offset;
    }

    private function readByte(): int
    {
        if ($this->offset >= $this->length) {
            throw new RuntimeException('Nieoczekiwany koniec danych CBOR.');
        }
        return ord($this->data[$this->offset++]);
    }

    private function readBytes(int $length): string
    {
        if ($length < 0 || $this->offset + $length > $this->length) {
            throw new RuntimeException('Nieprawidłowa długość danych CBOR.');
        }
        $value = substr($this->data, $this->offset, $length);
        $this->offset += $length;
        return $value;
    }

    private function readUnsigned(int $additional): int
    {
        if ($additional < 24) {
            return $additional;
        }
        if ($additional === 24) {
            return $this->readByte();
        }
        if ($additional === 25) {
            return unpack('nvalue', $this->readBytes(2))['value'];
        }
        if ($additional === 26) {
            return unpack('Nvalue', $this->readBytes(4))['value'];
        }
        if ($additional === 27) {
            $parts = unpack('Nhigh/Nlow', $this->readBytes(8));
            $value = ((int) $parts['high'] << 32) | (int) $parts['low'];
            if ($value < 0) {
                throw new RuntimeException('Liczba CBOR przekracza zakres tej platformy.');
            }
            return $value;
        }
        throw new RuntimeException('Nieobsługiwana lub nieokreślona długość CBOR.');
    }

    private function readItem(): mixed
    {
        $initial = $this->readByte();
        $major = $initial >> 5;
        $additional = $initial & 0x1f;

        if ($major === 0) {
            return $this->readUnsigned($additional);
        }
        if ($major === 1) {
            return -1 - $this->readUnsigned($additional);
        }
        if ($major === 2 || $major === 3) {
            return $this->readBytes($this->readUnsigned($additional));
        }
        if ($major === 4) {
            $length = $this->readUnsigned($additional);
            $items = [];
            for ($i = 0; $i < $length; $i++) {
                $items[] = $this->readItem();
            }
            return $items;
        }
        if ($major === 5) {
            $length = $this->readUnsigned($additional);
            $map = [];
            for ($i = 0; $i < $length; $i++) {
                $key = $this->readItem();
                if (!is_int($key) && !is_string($key)) {
                    throw new RuntimeException('Nieobsługiwany typ klucza mapy CBOR.');
                }
                $map[$key] = $this->readItem();
            }
            return $map;
        }
        if ($major === 6) {
            $this->readUnsigned($additional);
            return $this->readItem();
        }
        if ($major === 7) {
            return match ($additional) {
                20 => false,
                21 => true,
                22, 23 => null,
                24 => $this->readByte(),
                25 => $this->decodeHalfFloat(unpack('nvalue', $this->readBytes(2))['value']),
                26 => unpack('Gvalue', $this->readBytes(4))['value'],
                27 => unpack('Evalue', $this->readBytes(8))['value'],
                default => $additional,
            };
        }
        throw new RuntimeException('Nieobsługiwany typ CBOR.');
    }

    private function decodeHalfFloat(int $half): float
    {
        $sign = ($half >> 15) & 1;
        $exponent = ($half >> 10) & 0x1f;
        $fraction = $half & 0x3ff;
        if ($exponent === 0) {
            $value = $fraction * 2 ** -24;
        } elseif ($exponent === 31) {
            $value = $fraction === 0 ? INF : NAN;
        } else {
            $value = (1 + $fraction / 1024) * 2 ** ($exponent - 15);
        }
        return $sign ? -$value : $value;
    }
}

function goethe_cbor_decode(string $data, ?int &$consumed = null): mixed
{
    $decoder = new GoetheCborDecoder($data);
    $value = $decoder->decode();
    $consumed = $decoder->offset();
    return $value;
}
