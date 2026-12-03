/**
 * @name : caRetireAccessSpec.js
 * @description :: Tests the creator / MDO_LEADER gate in contentService.retireCAContentAPI
 */
var expect = require('chai').expect
var sinon = require('sinon')
var nock = require('nock')
var configUtil = require('sb-config-util')
var contentProvider = require('sb_content_provider_util')
var contentService = require('../../service/contentService')

var LEARNER = 'http://learner.test'
var ORG = 'org-dopt'

configUtil.setConfig('LEARNER_SERVICE_LOCAL_BASE_URL', LEARNER)

function makeReq (userId, roles) {
  var headers = {
    'x-authenticated-userid': userId,
    'x-authenticated-user-roles': roles,
    'x-authenticated-user-orgid': ORG
  }
  return {
    body: { request: { contentIds: ['do_1'] } },
    headers: headers,
    rspObj: {},
    get: function (name) { return headers[name] }
  }
}

function run (req) {
  return new Promise(function (resolve) {
    var res = { statusCode: null }
    res.status = function (code) { res.statusCode = code; return res }
    res.send = function (body) { res.body = body; resolve(res) }
    contentService.retireCAContentAPI(req, res)
  })
}

describe('retireCAContentAPI access gate', function () {
  beforeEach(function () {
    sinon.stub(contentProvider, 'compositeSearchV4').callsFake(function (data, headers, cb) {
      cb(null, {
        responseCode: 'OK',
        result: {
          content: [{
            identifier: 'do_1',
            createdBy: 'admin-1',
            createdFor: [ORG],
            courseCategory: 'Comprehensive Assessment'
          }]
        }
      })
    })
    sinon.stub(contentProvider, 'retireContent').callsFake(function (id, headers, cb) {
      cb(null, { responseCode: 'OK', result: {} })
    })
  })
  afterEach(function () { sinon.restore(); nock.cleanAll() })

  it('lets an MDO_LEADER retire a CA created by an MDO_ADMIN of the same org', async function () {
    nock(LEARNER).post('/private/user/v1/search')
      .reply(200, {
        responseCode: 'OK',
        result: {
          response: {
            content: [{
              userId: 'admin-1',
              rootOrgId: ORG,
              roles: ['MDO_ADMIN']
            }]
          }
        }
      })
    var res = await run(makeReq('leader-1', 'MDO_LEADER'))
    expect(res.statusCode).to.equal(200)
  })

  it('denies another MDO_ADMIN', async function () {
    var res = await run(makeReq('admin-2', 'MDO_ADMIN'))
    expect(res.statusCode).to.equal(401)
    expect(res.body.params.err).to.equal('ERR_RETIRE_CA_NOT_AUTHORIZED')
  })

  it('lets the creator retire without a user search', async function () {
    var res = await run(makeReq('admin-1', 'MDO_ADMIN'))
    expect(res.statusCode).to.equal(200)
  })
})
