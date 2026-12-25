import { useMemo } from 'react';
import { renderSVG } from 'uqr';
import { cn } from '@retainnote/lib/utils';

/** Keep the QR encoder’s fixed black and white contrast in either theme.
 * Only the encoded modules are rendered, never the pairing URL as markup. */
export function PairingCode({ value, label, className }: { value: string; label: string; className?: string }) {
	const svg = useMemo(() => renderSVG(value, { ecc: 'M', pixelSize: 5, border: 4 }), [value]);
	return <div className={cn('size-[208px] max-w-full rounded-md bg-(--retainnote-paper) [&>svg]:size-full', className)}
		role="img" aria-label={label} dangerouslySetInnerHTML={{ __html: svg }} />;
}
