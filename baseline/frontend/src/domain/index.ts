import * as article from './article'
import * as column from './column'
import * as approval from './approval'
import * as proofing from './proofing'
import * as publish from './publish'
import * as archive from './archive'
import * as retract from './retract'
import * as annex from './annex'
import * as reference from './reference'
import * as distribution from './distribution'
import * as format from './format'
import * as index from './catalog-index'
import * as notice from './notice'
import * as schedule from './schedule'
import * as seal from './seal'
import * as handover from './handover'
import * as monthly from './monthly'
import * as audit from './audit'

const DOMAINS = {
  article,
  column,
  approval,
  proofing,
  publish,
  archive,
  retract,
  annex,
  reference,
  distribution,
  format,
  index,
  notice,
  schedule,
  seal,
  handover,
  monthly,
  audit,
}

export function domainFor(key: string) {
  const domain = DOMAINS[key as keyof typeof DOMAINS]
  if (!domain) throw new Error(`没有登记名为 ${key} 的本地领域模块`)
  return domain
}

export * from './cross-module'
