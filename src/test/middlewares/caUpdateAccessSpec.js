/**
 * @name : caUpdateAccessSpec.js
 * @description :: Tests apiAccessForCAUpdate (request.middleware.js), the access gate on
 *                  PATCH /action/content/ca/v1/update/:contentId
 */
var expect = require('chai').expect
var sinon = require('sinon')
var nock = require('nock')
var configUtil = require('sb-config-util')
var contentProvider = require('sb_content_provider_util')
var requestMiddleware = require('../../middlewares/request.middleware')

var LEARNER = 'http://learner.test'
var ORG = 'org-dopt'
var CREATOR = 'admin-1'
var LEADER = 'leader-1'

configUtil.setConfig('LEARNER_SERVICE_LOCAL_BASE_URL', LEARNER)

function makeReq (userId, roles, orgId) {
  var headers = {
    'x-authenticated-userid': userId,
    'x-authenticated-user-roles': roles,
    'x-authenticated-user-orgid': orgId
  }
  return {
    params: { contentId: 'do_1' },
    headers: headers,
    rspObj: {},
    get: function (name) { return headers[name] }
  }
}

function makeRes () {
  var res = { statusCode: null, body: null }
  res.status = function (code) { res.statusCode = code; return res }
  res.send = function (body) { res.body = body; return res }
  return res
}

function stubContent (content) {
  sinon.stub(contentProvider, 'getContentUsingQuery').callsFake(function (id, qs, headers, cb) {
    cb(null, { responseCode: 'OK', result: { content: content } })
  })
}

function caContent (overrides) {
  return Object.assign({
    createdBy: CREATOR,
    collaborators: [],
    createdFor: [ORG],
    courseCategory: 'Comprehensive Assessment'
  }, overrides || {})
}

function learnerReturns (users) {
  return nock(LEARNER).post('/private/user/v1/search')
    .reply(200, { responseCode: 'OK', result: { response: { content: users } } })
}

// run the middleware; resolves with 'next' or the response it sent
function run (req) {
  return new Promise(function (resolve) {
    var res = makeRes()
    res.send = function (body) { res.body = body; resolve(res) }
    requestMiddleware.apiAccessForCAUpdate(req, res, function () { resolve('next') })
  })
}

describe('apiAccessForCAUpdate', function () {
  afterEach(function () { sinon.restore(); nock.cleanAll() })

  it('allows the creator without a user search', async function () {
    stubContent(caContent())
    expect(await run(makeReq(CREATOR, 'MDO_ADMIN', ORG))).to.equal('next')
  })

  it('allows the creator when createdBy is in prefixed form', async function () {
    stubContent(caContent({ createdBy: 'f:abc:' + CREATOR }))
    expect(await run(makeReq(CREATOR, 'MDO_ADMIN', ORG))).to.equal('next')
  })

  it('allows a collaborator', async function () {
    stubContent(caContent({ collaborators: ['collab-1'] }))
    expect(await run(makeReq('collab-1', 'CONTENT_CREATOR', ORG))).to.equal('next')
  })

  it('allows an MDO_LEADER of the same org when the creator is an MDO_ADMIN of that org', async function () {
    stubContent(caContent())
    var scope = learnerReturns([{ userId: CREATOR, rootOrgId: ORG, roles: [{ role: 'MDO_ADMIN' }] }])
    expect(await run(makeReq(LEADER, 'PUBLIC,MDO_LEADER', ORG))).to.equal('next')
    expect(scope.isDone()).to.equal(true)
  })

  it('denies another MDO_ADMIN of the same org (not a leader)', async function () {
    stubContent(caContent())
    var res = await run(makeReq('admin-2', 'MDO_ADMIN', ORG))
    expect(res.statusCode).to.equal(401)
    expect(res.body.params.err).to.equal('ERR_CA_UPDATE_NOT_AUTHORIZED')
  })

  it('denies an MDO_LEADER of a different org', async function () {
    stubContent(caContent())
    var res = await run(makeReq(LEADER, 'MDO_LEADER', 'org-other'))
    expect(res.statusCode).to.equal(401)
  })

  it('denies an MDO_LEADER when the creator is not an MDO_ADMIN', async function () {
    stubContent(caContent())
    learnerReturns([{ userId: CREATOR, rootOrgId: ORG, roles: ['CONTENT_CREATOR'] }])
    var res = await run(makeReq(LEADER, 'MDO_LEADER', ORG))
    expect(res.statusCode).to.equal(401)
  })

  it('denies an MDO_LEADER when the creator belongs to another org', async function () {
    stubContent(caContent())
    learnerReturns([{ userId: CREATOR, rootOrgId: 'org-other', roles: ['MDO_ADMIN'] }])
    var res = await run(makeReq(LEADER, 'MDO_LEADER', ORG))
    expect(res.statusCode).to.equal(401)
  })

  it('denies an MDO_LEADER on non-CA content', async function () {
    stubContent(caContent({ courseCategory: 'Course' }))
    var res = await run(makeReq(LEADER, 'MDO_LEADER', ORG))
    expect(res.statusCode).to.equal(401)
  })

  it('returns 500 when the user search fails', async function () {
    stubContent(caContent())
    nock(LEARNER).post('/private/user/v1/search').reply(500, { responseCode: 'SERVER_ERROR' })
    var res = await run(makeReq(LEADER, 'MDO_LEADER', ORG))
    expect(res.statusCode).to.equal(500)
    expect(res.body.params.err).to.equal('ERR_CONTENT_UPDATE_FAILED')
  })

  it('passes through the content-read error status', async function () {
    sinon.stub(contentProvider, 'getContentUsingQuery').callsFake(function (id, qs, headers, cb) {
      cb(null, { responseCode: 'RESOURCE_NOT_FOUND', statusCode: 404, params: { err: 'NOT_FOUND', errmsg: 'x' } })
    })
    var res = await run(makeReq(LEADER, 'MDO_LEADER', ORG))
    expect(res.statusCode).to.equal(404)
  })
})
