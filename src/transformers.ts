import { EDIT }                    from '@itrocks/transformer'
import { HTML }                    from '@itrocks/transformer'
import { IGNORE }                  from '@itrocks/transformer'
import { INPUT }                   from '@itrocks/transformer'
import { JSON }                    from '@itrocks/transformer'
import { OUTPUT }                  from '@itrocks/transformer'
import { setPropertyTransformers } from '@itrocks/transformer'

export function setTreeTransformers<T extends object>(target: T, property: keyof T)
{
	setPropertyTransformers(target, property, [
		{ format: HTML, direction: EDIT,   transformer: () => '' },
		{ format: HTML, direction: INPUT,  transformer: () => IGNORE },
		{ format: HTML, direction: OUTPUT, transformer: () => '' },
		{ format: JSON, direction: INPUT,  transformer: () => IGNORE }
	])
}

export function treePathBytes(path: string): Buffer
{
	return Buffer.from(path, 'latin1')
}

export function treePathValue(value: unknown): string | undefined
{
	if (Buffer.isBuffer(value)) {
		return value.toString('latin1')
	}
	return (typeof value === 'string') ? value : undefined
}
