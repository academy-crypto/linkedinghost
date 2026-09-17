



import { Resend } from 'resend';

const resend = new Resend('test sssssasasadadadasdsa');

resend.emails.send({
  from: 'onboarding@resend.dev',
  to: 'lucitecsolucoes6@gmail.com',
  subject: 'Hello World',
  html: '<p>Congrats on sending your <strong>first email</strong>!</p>'
});


api key : test sssssasasadadadasdsa