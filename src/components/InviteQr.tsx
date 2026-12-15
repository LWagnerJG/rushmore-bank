"use client";

import { QRCodeSVG } from "qrcode.react";

/** Isolated so Lobby/Settings can lazy-load qrcode.react off the critical path. */
export function InviteQr({
  value,
  size,
  marginSize,
  title,
}: {
  value: string;
  size: number;
  marginSize: number;
  title: string;
}) {
  return (
    <QRCodeSVG
      value={value}
      size={size}
      bgColor="#f5f0e7"
      fgColor="#23483e"
      level="M"
      marginSize={marginSize}
      title={title}
    />
  );
}
