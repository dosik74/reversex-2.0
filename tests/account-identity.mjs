import assert from 'node:assert/strict';
import { accountIdentity } from '../src/lib/accountIdentity.ts';

const user={id:'a',email:'member@example.org'};
const profile={id:'a',username:'member'};
assert.deepEqual(accountIdentity(user,profile),{username:'member',email:user.email});
assert.deepEqual(accountIdentity(user,{id:'b',username:'other'}),{username:null,email:user.email});
assert.deepEqual(accountIdentity({id:'a',email:'alias@users.reversex.app'},profile),{username:'alias',email:null});
assert.deepEqual(accountIdentity({id:'a',email:''},profile),{username:'member',email:null});
console.log('Account identity tests passed');
