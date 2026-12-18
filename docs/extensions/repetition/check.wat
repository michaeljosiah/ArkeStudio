;; Find the first adjacent, case-sensitive repetition of a space-separated
;; word or phrase up to 64 UTF-8 bytes long. All offsets are byte offsets.
(module
  (memory (export "memory") 1 1)
  (data (i32.const 32768) "Repeated phrase: ")
  (data (i32.const 33000) "No adjacent repeat found.")
  (func (export "run") (param $size i32) (result i32)
    (local $start i32) (local $width i32) (local $next i32) (local $i i32)
    (loop $word
      (if (i32.ge_u (local.get $start) (local.get $size)) (then
        (memory.copy (i32.const 32768) (i32.const 33000) (i32.const 25))
        (return (i32.const 25))))
      (local.set $width (i32.const 1))
      (block $advance
        (br_if $advance (i32.le_u (i32.load8_u (local.get $start)) (i32.const 32)))
        (if (local.get $start) (then
          (br_if $advance (i32.gt_u (i32.load8_u (i32.sub (local.get $start) (i32.const 1))) (i32.const 32)))))
        (loop $phrase
          (local.set $next (i32.add (i32.add (local.get $start) (local.get $width)) (i32.const 1)))
          (br_if $advance (i32.gt_u (i32.add (local.get $next) (local.get $width)) (local.get $size)))
          (block $longer
            (br_if $longer (i32.ne (i32.load8_u (i32.sub (local.get $next) (i32.const 1))) (i32.const 32)))
            (local.set $i (i32.const 0))
            (loop $compare
              (br_if $longer (i32.ne
                (i32.load8_u (i32.add (local.get $start) (local.get $i)))
                (i32.load8_u (i32.add (local.get $next) (local.get $i)))))
              (local.set $i (i32.add (local.get $i) (i32.const 1)))
              (br_if $compare (i32.lt_u (local.get $i) (local.get $width))))
            (if (i32.lt_u (i32.add (local.get $next) (local.get $width)) (local.get $size)) (then
              (br_if $longer (i32.gt_u (i32.load8_u (i32.add (local.get $next) (local.get $width))) (i32.const 32)))))
            (memory.copy (i32.const 32785) (local.get $start) (local.get $width))
            (return (i32.add (i32.const 17) (local.get $width))))
          (local.set $width (i32.add (local.get $width) (i32.const 1)))
          (br_if $phrase (i32.le_u (local.get $width) (i32.const 64)))))
      (local.set $start (i32.add (local.get $start) (i32.const 1)))
      (br $word))
    unreachable))
