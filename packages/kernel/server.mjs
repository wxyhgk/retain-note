import { Service } from '@deepseek-ai/cordis';

/** Registers capabilities for the lifetime of the plugin which declares them. */
export class Capabilities extends Service {
	/**
	 * @param {import('@deepseek-ai/cordis').Context} ctx
	 * @param {import('./server.mjs').CapabilityRegistrar} registrar
	 */
	constructor(ctx, registrar) {
		super(ctx, 'capabilities');
		/** @param {import('./server.mjs').CapabilityPackage} definition */
		this.register = function (definition) {
			return this.ctx.effect(() => registrar.register(definition), `capabilities.register(${definition.id})`);
		};
	}
}
