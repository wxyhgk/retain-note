/**
 * An error the RetainNote's API answers with `status` (api.mjs turns it into the answer): for the parts that are asked
 * through it (apps, capabilities, files, settings) without their knowing the API itself. api.mjs exports it too, for
 * the routes.
 */
export function refuse(status, message) {
	return Object.assign(new Error(message), { statusCode: status });
}
