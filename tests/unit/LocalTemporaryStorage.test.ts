import { afterEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalTemporaryStorage } from '../../src/adapters/LocalTemporaryStorage.js';

const storage = new LocalTemporaryStorage();
const workspaces: string[] = [];

async function newWorkspace(): Promise<string> {
  const workspace = await storage.createWorkspace();
  workspaces.push(workspace);
  return workspace;
}

afterEach(async () => {
  await Promise.all(workspaces.splice(0).map((path) => rm(path, { recursive: true, force: true })));
});

describe('LocalTemporaryStorage', () => {
  it('cria um workspace temporário dentro de tmpdir', async () => {
    const workspace = await newWorkspace();

    expect(workspace.startsWith(tmpdir())).toBe(true);
    expect((await stat(workspace)).isDirectory()).toBe(true);
  });

  it('grava a entrada em input/', async () => {
    const workspace = await newWorkspace();

    const path = await storage.writeInput(workspace, 'input-forms.xml', Buffer.from('<input-forms />'));

    expect(path).toBe(join(workspace, 'input', 'input-forms.xml'));
    expect(await readFile(path, 'utf8')).toBe('<input-forms />');
  });

  it('prepara a pasta output/', async () => {
    const workspace = await newWorkspace();

    const outputDirectory = await storage.prepareOutput(workspace);

    expect(outputDirectory).toBe(join(workspace, 'output'));
    expect((await stat(outputDirectory)).isDirectory()).toBe(true);
  });

  it('lê um arquivo de saída existente', async () => {
    const workspace = await newWorkspace();
    const outputDirectory = await storage.prepareOutput(workspace);
    await writeFile(join(outputDirectory, 'item-submission.xml'), '<item-submission />');

    expect(await storage.readOutput(outputDirectory, 'item-submission.xml')).toBe('<item-submission />');
  });

  it('devolve null quando a saída não existe', async () => {
    const workspace = await newWorkspace();
    const outputDirectory = await storage.prepareOutput(workspace);

    expect(await storage.readOutput(outputDirectory, 'nao-existe.xml')).toBeNull();
  });

  it('remove o workspace inteiro', async () => {
    const workspace = await storage.createWorkspace();
    await mkdir(join(workspace, 'output'));

    await storage.removeWorkspace(workspace);

    await expect(stat(workspace)).rejects.toThrow();
  });
});
