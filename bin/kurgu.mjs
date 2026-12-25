#!/usr/bin/env node
import { enableCompileCache } from 'node:module';

enableCompileCache?.();
const { main } = await import('../src/cli.mjs');
process.exitCode = await main(process.argv.slice(2));
