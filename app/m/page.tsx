// /m on its own (a link cut short, or typed by hand): the catch-all beside it
// needs at least one segment, so this sends the browser to Today.
import { redirect } from 'next/navigation';

export default function MobileRoot(): never {
  redirect('/today');
}
