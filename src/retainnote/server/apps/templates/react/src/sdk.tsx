import { useEffect, useState, type ComponentProps } from 'react';
import './sdk.css';

/** Read a saved value and write against its latest known revision. */
export function useAppJson<T>(name: string) {
	const [record, setRecord] = useState<{ name: string; value: T | null; revision: string | null }>();
	const [error, setError] = useState<Error>();
	const [reload, setReload] = useState(0);
	const current = record?.name === name ? record : undefined;
	useEffect(() => {
		let live = true;
		window.retainnote.data.readJson<T>(name).then(
			(found) => { if (live) setRecord({ name, value: found?.value ?? null, revision: found?.revision ?? null }); },
			(cause) => { if (live) setError(cause); },
		);
		return () => { live = false; };
	}, [name, reload]);

	return {
		ready: Boolean(current),
		value: current?.value ?? null,
		error,
		reload() {
			setRecord(undefined);
			setError(undefined);
			setReload((version) => version + 1);
		},
		async save(value: T) {
			if (!current) return;
			try {
				const { revision } = await window.retainnote.data.writeJson(name, value, current.revision);
				setRecord({ name, value, revision });
				setError(undefined);
			} catch (cause) {
				setError(cause instanceof Error ? cause : new Error(String(cause)));
				throw cause;
			}
		},
	};
}

export function AppButton({ className, type = 'button', ...props }: ComponentProps<'button'>) {
	return <button {...props} type={type} className={['retainnote-app-button', className].filter(Boolean).join(' ')} />;
}
