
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
