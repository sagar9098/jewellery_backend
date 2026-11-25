import { Notification } from './operations.model.js';
import { storePolicy } from './catalog.service.js';
import { sendMail } from '../auth/recovery.service.js';
export async function orderNotice(user, order, message) {
  const policy = await storePolicy();
  if (policy.notifyOrderUpdates === false) return;
  const notification = await Notification.create({
    user: user._id,
    title: 'Order ' + order.number,
    body: message,
    link: '/account/orders/' + order._id,
    emailStatus: policy.emailOrderUpdates ? 'pending' : 'disabled'
  });
  if (policy.emailOrderUpdates) {
    try {
      await sendMail(user.contactEmail || user.email, 'Order ' + order.number, message + '\nYour order is available in your studio account.');
      notification.emailStatus = 'sent';
    } catch {
      notification.emailStatus = 'failed';
    }
    await notification.save();
  }
}
