export function accountIdentity(
  user: {id:string; email:string},
  profile: {id:string; username:string} | null,
) {
  const address = user.email.trim();
  const alias = /^([^@]+)@users\.reversex\.app$/i.exec(address);
  const name = profile?.id === user.id ? profile.username?.trim() : '';
  return {
    username: alias?.[1] || name || null,
    email: alias ? null : address || null,
  };
}
