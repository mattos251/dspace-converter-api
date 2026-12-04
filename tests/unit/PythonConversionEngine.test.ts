import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyBaseLogger } from 'fastify';
import { PythonConversionEngine } from '../../src/adapters/PythonConversionEngine.js';
import { ConversionError, ServiceBusyError } from '../../src/conversion/errors.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'engine-test-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

// Scripts em .cjs: o projeto é ESM ("type": "module"), mas o teste precisa de require
async function createScript(body: string): Promise<string> {
  const path = join(dir, 'script.cjs');
  await writeFile(path, body);
  return path;
}

function createLogger() {
  return { info: vi.fn(), error: vi.fn(), debug: vi.fn(), warn: vi.fn() };
}

function createEngine(scriptPath: string, overrides: Partial<ConstructorParameters<typeof PythonConversionEngine>[0]> = {}) {
  const logger = createLogger();
  const engine = new PythonConversionEngine({
    pythonBin: process.execPath,
    scriptPath,
    timeoutMs: 5000,
    maxConcurrent: 10,
    logger: logger as unknown as FastifyBaseLogger,
    ...overrides,
  });
  return { engine, logger };
}

describe('PythonConversionEngine', () => {
  it('resolve quando o script termina com código 0', async () => {
    const { engine, logger } = createEngine(await createScript('process.exit(0)'));

    await expect(engine.execute('input.xml', 'out')).resolves.toBeUndefined();
    expect(logger.info).toHaveBeenCalledWith('Conversão concluída');
  });

  it('passa o caminho de entrada e a pasta de saída como argumentos', async () => {
    const argsFile = join(dir, 'args.json');
    const script = await createScript(
      `require('node:fs').writeFileSync(${JSON.stringify(argsFile)}, JSON.stringify(process.argv.slice(2)));`,
    );
    const { engine } = createEngine(script);

    await engine.execute('entrada.xml', 'saida');

    expect(JSON.parse(await readFile(argsFile, 'utf8'))).toEqual(['entrada.xml', 'saida']);
  });

  it('rejeita com ConversionError e registra stderr quando o script falha', async () => {
    const { engine, logger } = createEngine(
      await createScript("process.stderr.write('falhou aqui'); process.exit(3);"),
    );

    await expect(engine.execute('input.xml', 'out')).rejects.toBeInstanceOf(ConversionError);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ code: 3, stderr: 'falhou aqui' }),
      'Erro na conversão Python',
    );
  });

  it('rejeita com ConversionError quando o tempo limite é excedido', async () => {
    const { engine, logger } = createEngine(await createScript('setTimeout(() => {}, 60000);'), {
      timeoutMs: 200,
    });

    await expect(engine.execute('input.xml', 'out')).rejects.toThrow('tempo limite');
    expect(logger.error).toHaveBeenCalledWith({ timeoutMs: 200 }, 'Tempo limite da conversão excedido');
  });

  it('rejeita com ConversionError quando o executável não existe', async () => {
    const { engine, logger } = createEngine(await createScript('process.exit(0)'), {
      pythonBin: join(dir, 'nao-existe'),
    });

    await expect(engine.execute('input.xml', 'out')).rejects.toThrow('Não foi possível iniciar');
    expect(logger.error).toHaveBeenCalledWith(expect.objectContaining({ err: expect.any(Error) }), 'Erro ao iniciar Python');
  });

  it('recusa com ServiceBusyError quando o limite de conversões simultâneas é atingido', async () => {
    const { engine } = createEngine(await createScript('setTimeout(() => {}, 300);'), { maxConcurrent: 1 });

    const first = engine.execute('input.xml', 'out');
    await expect(engine.execute('input.xml', 'out')).rejects.toBeInstanceOf(ServiceBusyError);
    await expect(first).resolves.toBeUndefined();
  });

  it('libera a vaga após uma conversão com falha', async () => {
    const { engine } = createEngine(await createScript('process.exit(3);'), { maxConcurrent: 1 });

    await expect(engine.execute('input.xml', 'out')).rejects.toBeInstanceOf(ConversionError);
    await expect(engine.execute('input.xml', 'out')).rejects.toBeInstanceOf(ConversionError);
  });
});
