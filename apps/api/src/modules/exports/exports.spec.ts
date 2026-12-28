import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { createRequire } from 'node:module';
import { inflateRawSync } from 'node:zlib';
import request from 'supertest';
import { PrismaService } from '../../prisma/prisma.service';
import { JwtAuthGuard } from '../auth/guards';
import { GradingService } from '../grading/grading.service';
import { TestsService } from '../tests/tests.service';
import { ExportsController } from './exports.controller';
import { ExportsService } from './exports.service';
import { svgToPngBuffer } from './exam-docx-math';

function zipEntries(zip: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  for (let offset = 0; offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50;) {
    const size = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const start = offset + 30 + nameLength + zip.readUInt16LE(offset + 28);
    entries.set(
      zip.toString('utf8', offset + 30, offset + 30 + nameLength),
      zip.subarray(start, start + size),
    );
    offset = start + size;
  }
  return entries;
}

function documentXml(zip: Buffer): string {
  const xml = zipEntries(zip).get('word/document.xml');
  if (!xml) throw new Error('DOCX does not contain word/document.xml');
  return inflateRawSync(xml).toString('utf8');
}

const safeSvg = '<svg viewBox="0 0 32 16"><rect width="32" height="16" fill="red"/></svg>';
const unsafeSvg =
  '<svg viewBox="0 0 32 16"><use href="&#x68;ttps://example.invalid/a.svg#x"/></svg>';
const createdAt = new Date('2026-01-01');
const questions = (
  ['SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'SHORT_ANSWER', 'ESSAY'] as const
).map((type, i) => ({
  id: type,
  type,
  order: i,
  points: 2,
  createdAt,
  prompt:
    i === 0
      ? `Question 0 with $x^2$ and $\\frac{1$\n\n$$\\frac{1}{2}$$\n\n\`\`\`svg\n${safeSvg}\n\`\`\`\n\n\`\`\`svg\n${unsafeSvg}\n\`\`\``
      : `Question ${i}`,
  explanation: 'private explanation',
  options:
    i < 3
      ? [
          { id: 'a', text: 'Incorrect choice', isCorrect: false, order: 0 },
          {
            id: 'b',
            text: 'Correct choice',
            isCorrect: true,
            order: 1,
            explanation: 'private option',
          },
        ]
      : [],
  rubric: {
    acceptedAnswers: ['private short'],
    modelAnswer: 'private essay',
    criteria: [{ points: 2, description: 'private criterion' }],
  },
}));

describe('Exam exports', () => {
  let app: INestApplication;
  const path = '/tests/test/export';

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ExportsController],
      providers: [
        ExportsService,
        TestsService,
        { provide: GradingService, useValue: {} },
        {
          provide: PrismaService,
          useValue: {
            test: {
              findUnique: jest.fn().mockResolvedValue({
                id: 'test',
                authorId: 'owner',
                title: 'Exam',
                createdAt,
                updatedAt: createdAt,
                versions: [{ id: 'v1', title: 'Exam', createdAt, questionSnapshots: questions }],
              }),
            },
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: import('@nestjs/common').ExecutionContext) => {
          const req = context
            .switchToHttp()
            .getRequest<{ headers: { authorization?: string }; user?: { id: string } }>();
          if (!req.headers.authorization) return false;
          req.user = { id: req.headers.authorization };
          return true;
        },
      })
      .compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('rejects non-owners for both modes and both formats', async () => {
    for (const kind of ['source', 'docx']) {
      for (const mode of ['student', 'teacher']) {
        await request(app.getHttpServer())
          .get(`${path}/${kind}?mode=${mode}`)
          .set('Authorization', 'other')
          .expect(403);
      }
    }
    await request(app.getHttpServer()).get(`${path}/docx`).expect(403);
    await request(app.getHttpServer())
      .get(`${path}/docx?shuffleOptions=invalid`)
      .set('Authorization', 'owner')
      .expect(400);
  });

  it('strips student source fields and creates a valid, answer-free DOCX for all question types', async () => {
    const source = await request(app.getHttpServer())
      .get(`${path}/source`)
      .set('Authorization', 'owner')
      .expect(200)
      .expect('Cache-Control', 'private, no-store');
    expect(source.text).not.toMatch(
      /isCorrect|rubric|acceptedAnswers|explanation|modelAnswer|private/,
    );
    const response = await download('mode=student&variantCount=2');
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="de-thi-student-101.docx"',
    );
    const file: Buffer = response.body;
    expect(file.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 3, 4]));
    const xml = documentXml(file);
    for (let i = 0; i < 5; i++) expect(xml).toContain(`Question ${i}`);
    expect(xml).toContain('Mã đề 102');
    expect(xml.match(/<w:pageBreakBefore\b/g)).toHaveLength(1);
    expect(xml).not.toMatch(/Đáp án|private/);
  });

  it('writes inline superscripts and centered display fractions as OMML, and preserves malformed TeX', async () => {
    const response = await download('mode=student');
    const xml = documentXml(response.body);
    expect(xml).toMatch(/Question 0 with <\/w:t><\/w:r><m:oMath\b[^>]*><m:sSup>/);
    expect(xml).toMatch(
      /<m:oMathPara\b[^>]*><m:oMathParaPr><m:jc m:val="center"\/><\/m:oMathParaPr><m:oMath\b[^>]*><m:f>/,
    );
    expect(xml).toContain(' and $\\frac{1$</w:t>');
    expect(xml.match(/<m:oMath\b/g)).toHaveLength(2);
    expect(xml).not.toContain('$x^2$');
  });

  it('embeds a high-resolution PNG when available and safely replaces rejected SVGs', async () => {
    let nativeAvailable = true;
    try {
      createRequire(__filename)('@resvg/resvg-js');
    } catch {
      nativeAvailable = false;
    }
    const response = await download('mode=student');
    const pngs = [...zipEntries(response.body)].filter(([name]) =>
      /^word\/media\/.*\.png$/.test(name),
    );
    expect(pngs).toHaveLength(nativeAvailable ? 1 : 0);
    if (nativeAvailable) {
      const compressed = pngs[0]?.[1];
      if (!compressed) throw new Error('Expected an embedded PNG');
      const png = inflateRawSync(compressed);
      expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([960, 480]);
    }
    const xml = documentXml(response.body);
    expect(xml.match(/\[Hình SVG: xem bản in\/PDF\]/g)).toHaveLength(nativeAvailable ? 1 : 2);
    expect(xml).not.toContain('example.invalid');
  });

  it.each(['<script/>', '<foreignObject/>', '<image/>', '<g onclick="x"/>'])(
    'rejects unsafe SVG content %s',
    (body) => expect(svgToPngBuffer(`<svg viewBox="0 0 32 16">${body}</svg>`)).toBeUndefined(),
  );

  it('writes the label of the shuffled correct choice in the teacher key', async () => {
    const response = await download('mode=teacher&shuffleOptions=true&startCode=208&seed=2');
    const xml = documentXml(response.body);
    const keyIndex = xml.indexOf('Đáp án — Mã đề 208');
    expect(keyIndex).toBeGreaterThan(0);
    const correctLabel = /([AB])\. Correct choice/.exec(xml.slice(0, keyIndex))?.[1];
    expect(correctLabel).toBeDefined();
    const tableRows = xml.slice(keyIndex).split('<w:tr>');
    expect(tableRows[2]).toContain(`<w:t xml:space="preserve">${correctLabel}</w:t>`);
    expect(xml).toContain('private short');
    expect(xml).toContain('private essay');
    expect(xml).toContain('private criterion');
  });

  function download(query: string) {
    return request(app.getHttpServer())
      .get(`${path}/docx?${query}`)
      .set('Authorization', 'owner')
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      })
      .expect(200)
      .expect(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
  }
});
