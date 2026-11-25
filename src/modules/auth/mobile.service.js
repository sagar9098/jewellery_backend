import { User } from '../../models.js';
import { fail } from '../../middlewares/auth.middleware.js';
async function verifyRequest(user, resource, code) {
  const sid = process.env.TWILIO_ACCOUNT_SID,
    secret = process.env.TWILIO_AUTH_TOKEN,
    service = process.env.TWILIO_VERIFY_SERVICE_SID;
  if (!sid || !secret || !service) fail(503, 'Mobile verification is not configured. Use email verification or contact the studio.');
  if (!/^VA[a-fA-F0-9]{32}$/.test(service) || !/^AC[a-fA-F0-9]{32}$/.test(sid)) fail(503, 'Mobile verification configuration is invalid.');
  if (!/^[6-9]\d{9}$/.test(user.phone || '')) fail(400, 'Save a valid 10-digit Indian mobile number in your profile first.');
  const body = new URLSearchParams({
    To: '+91' + user.phone,
    ...(code ? {
      Code: code
    } : {
      Channel: 'sms'
    })
  });
  const response = await fetch('https://verify.twilio.com/v2/Services/' + service + '/' + resource, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(sid + ':' + secret).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body,
    signal: AbortSignal.timeout(15000)
  });
  const result = await response.json();
  if (!response.ok) fail(400, 'Mobile verification could not be completed. Check the code or request a new one.');
  return result;
}
export async function sendMobileCode(user) {
  await verifyRequest(user, 'Verifications');
}
export async function checkMobileCode(user, code) {
  const result = await verifyRequest(user, 'VerificationCheck', code);
  if (result.status !== 'approved') fail(400, 'The code is invalid or expired.');
  const updated = await User.updateOne({
    _id: user._id,
    phone: user.phone
  }, {
    $set: {
      phoneVerified: true
    }
  });
  if (!updated.matchedCount) fail(409, 'Your mobile number changed. Request a new code.');
  user.phoneVerified = true;
  return user;
}
