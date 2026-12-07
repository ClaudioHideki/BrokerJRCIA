import {expect,it} from 'vitest';
import {minimatch,escape} from 'minimatch';
it.each(['!support.txt','#support.txt'])('matches only the literal escaped name %s',name=>{
 const pattern=escape(name);
 expect(minimatch(name,pattern)).toBe(true);
 expect(minimatch('another.txt',pattern)).toBe(false);
});
