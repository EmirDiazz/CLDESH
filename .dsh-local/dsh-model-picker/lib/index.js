import z from '@deepseek-ai/schemastery';

// Host half: declares the picker preferences so the browser picker persists them in the profile, not browser storage.
// DSH 0.2.x dropped `settings.register`: the client reads them through `configForms.get(...)`.
export const name = 'model-picker';

export const Config = z.object({
	favorites: z.array(z.string()).default([]).volatile(),
	recents: z.array(z.string()).default([]).volatile(),
	hidden: z.array(z.string()).default([]).volatile(),
	hiddenProviders: z.array(z.string()).default([]).volatile(),
	pinnedProviders: z.array(z.string()).default([]).volatile(),
	prioritizeInGroups: z.boolean().default(true).volatile(),
	defaultEfforts: z.dict(z.string()).default({}).volatile(),
	aliases: z.dict(z.string()).default({}).volatile(),
});

export function apply(ctx) {
	ctx.inject(['settings'], (sctx) => {
		const settings = sctx.settings;
		// 0.2.x: the picker is the page for these fields; no generated form in Ajustes.
		if (typeof settings?.configure === 'function' && ctx.fiber) {
			try { sctx.effect(() => settings.configure({ auto: false }, ctx.fiber)); } catch { /* no page policy */ }
		}
		// 0.1.x: own namespace through `register`.
		if (typeof settings?.register === 'function') settings.register(name, Config, { base: Config({}) });
	});
}
