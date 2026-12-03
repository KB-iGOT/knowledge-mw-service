/**
 * Shared access rules for Comprehensive Assessment (CA) content.
 *
 * The rule: the creator may always act on their own CA; anyone else may act only if they are an
 * MDO_LEADER of the org in the content's createdFor, and every creator is an MDO_ADMIN of that same org.
 */
var _ = require('underscore')
var lodash = require('lodash')
var request = require('request')
var configUtil = require('sb-config-util')
var logger = require('sb_logger_util_v2')
var responseCode = require('../service/messageUtil').RESPONSE_CODE

// roles can come back as ['X'], [{ role: 'X' }] or nested under organisations[].roles
function getUserRoleNames (user) {
  var roles = _.map(user.roles || [], function (r) { return _.isString(r) ? r : r.role })
  _.each(user.organisations || [], function (org) { roles = roles.concat(org.roles || []) })
  return roles
}

// true only if every creator is an MDO_ADMIN whose rootOrgId is the given org
function areCreatorsMdoAdminsOfOrg (creatorIds, orgId, req, callback) {
  var reqData = {
    request: {
      filters: { userId: creatorIds },
      limit: creatorIds.length
    }
  }
  // private endpoint: validateToken has already stripped x-authenticated-user-token,
  // which the public /v1/user/search requires
  var httpOptions = {
    url: configUtil.getConfig('LEARNER_SERVICE_LOCAL_BASE_URL') + '/private/user/v1/search',
    headers: { 'Content-Type': 'application/json' },
    method: 'POST',
    body: reqData,
    json: true
  }
  request(httpOptions, function (err, httpResponse, res) {
    if (err || !res || res.responseCode !== responseCode.SUCCESS) {
      logger.error({
        msg: 'User search failed while validating CA creators',
        err: err || res,
        additionalInfo: { creatorIds }
      }, req)
      return callback(new Error('USER_SEARCH_FAILED'))
    }
    var users = lodash.get(res, 'result.response.content', [])
    var allowed = _.every(creatorIds, function (creatorId) {
      var user = _.findWhere(users, { userId: creatorId }) || _.findWhere(users, { id: creatorId })
      return !!user && user.rootOrgId === orgId && _.contains(getUserRoleNames(user), 'MDO_ADMIN')
    })
    callback(null, allowed)
  })
}

// MDO_LEADER of the caller's org, with every content in that org's createdFor
function isMdoLeaderOfContentOrg (req, contents) {
  var userRoles = (req.get('x-authenticated-user-roles') || '').split(',')
  var userOrgId = req.get('x-authenticated-user-orgid')
  var isSameOrg = _.every(contents, function (content) {
    return lodash.includes(content.createdFor, userOrgId)
  })
  return _.contains(userRoles, 'MDO_LEADER') && !!userOrgId && isSameOrg
}

module.exports.getUserRoleNames = getUserRoleNames
module.exports.areCreatorsMdoAdminsOfOrg = areCreatorsMdoAdminsOfOrg
module.exports.isMdoLeaderOfContentOrg = isMdoLeaderOfContentOrg
