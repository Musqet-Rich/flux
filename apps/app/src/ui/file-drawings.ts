// One line for each drawing of a file, so there are more than a file of code may bring in.
// oxlint-disable import/max-dependencies
import type { FileKind } from '../files/file-kind.ts';
import archive from '@phosphor-icons/core/regular/file-archive.svg?path';
import audio from '@phosphor-icons/core/regular/file-audio.svg?path';
import cSharp from '@phosphor-icons/core/regular/file-c-sharp.svg?path';
import c from '@phosphor-icons/core/regular/file-c.svg?path';
import code from '@phosphor-icons/core/regular/file-code.svg?path';
import cpp from '@phosphor-icons/core/regular/file-cpp.svg?path';
import css from '@phosphor-icons/core/regular/file-css.svg?path';
import csv from '@phosphor-icons/core/regular/file-csv.svg?path';
import doc from '@phosphor-icons/core/regular/file-doc.svg?path';
import html from '@phosphor-icons/core/regular/file-html.svg?path';
import image from '@phosphor-icons/core/regular/file-image.svg?path';
import ini from '@phosphor-icons/core/regular/file-ini.svg?path';
import jpg from '@phosphor-icons/core/regular/file-jpg.svg?path';
import js from '@phosphor-icons/core/regular/file-js.svg?path';
import jsx from '@phosphor-icons/core/regular/file-jsx.svg?path';
import lock from '@phosphor-icons/core/regular/file-lock.svg?path';
import md from '@phosphor-icons/core/regular/file-md.svg?path';
import pdf from '@phosphor-icons/core/regular/file-pdf.svg?path';
import png from '@phosphor-icons/core/regular/file-png.svg?path';
import ppt from '@phosphor-icons/core/regular/file-ppt.svg?path';
import py from '@phosphor-icons/core/regular/file-py.svg?path';
import rs from '@phosphor-icons/core/regular/file-rs.svg?path';
import sql from '@phosphor-icons/core/regular/file-sql.svg?path';
import svg from '@phosphor-icons/core/regular/file-svg.svg?path';
import text from '@phosphor-icons/core/regular/file-text.svg?path';
import ts from '@phosphor-icons/core/regular/file-ts.svg?path';
import tsx from '@phosphor-icons/core/regular/file-tsx.svg?path';
import txt from '@phosphor-icons/core/regular/file-txt.svg?path';
import video from '@phosphor-icons/core/regular/file-video.svg?path';
import vue from '@phosphor-icons/core/regular/file-vue.svg?path';
import xls from '@phosphor-icons/core/regular/file-xls.svg?path';
import zip from '@phosphor-icons/core/regular/file-zip.svg?path';
import plain from '@phosphor-icons/core/regular/file.svg?path';
import open from '@phosphor-icons/core/regular/folder-open.svg?path';
import folder from '@phosphor-icons/core/regular/folder.svg?path';
import settings from '@phosphor-icons/core/regular/gear-six.svg?path';

// Each by the kind of file it stands for, as `files/file-kind.ts` names them (ADR 0072).
export const fileDrawings = {
  archive,
  audio,
  cSharp,
  c,
  code,
  cpp,
  css,
  csv,
  doc,
  html,
  image,
  ini,
  jpg,
  js,
  jsx,
  lock,
  md,
  pdf,
  png,
  ppt,
  py,
  rs,
  sql,
  svg,
  text,
  ts,
  tsx,
  txt,
  video,
  vue,
  xls,
  zip,
  plain,
  open,
  folder,
  settings,
} as const satisfies Record<FileKind, string>;
