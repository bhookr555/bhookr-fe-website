import Image from "next/image";

/** BHOOKR "B" mark (same artwork as the browser-tab icon). */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <Image
      src="/bhookr-mark.png"
      alt="Bhookr"
      width={size}
      height={size}
      priority
      className="shrink-0 rounded-crm"
      style={{ width: size, height: size }}
    />
  );
}
