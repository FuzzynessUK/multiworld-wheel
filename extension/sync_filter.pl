#!/usr/bin/perl
# Copies the word filter (extension/wordfilter.js, between the WORDFILTER markers) into every
# file given, replacing the copy between the same markers there, or inserting it before the
# line that matches --before (first time only).
#   perl extension/sync_filter.pl extension/worker.js
#   perl extension/sync_filter.pl --before '^function castVote' page.html
use strict;
use warnings;
use FindBin;

my $before;
if (@ARGV && $ARGV[0] eq '--before') { shift; $before = shift; }
@ARGV or die "Usage: perl sync_filter.pl [--before REGEX] FILE...\n";

open my $fh, '<:raw', "$FindBin::Bin/wordfilter.js" or die "wordfilter.js: $!\n";
my $src = do { local $/; <$fh> };
close $fh;
my ($block) = $src =~ m{(// WORDFILTER-START\n.*?// WORDFILTER-END\n)}s or die "No WORDFILTER block in wordfilter.js\n";

for my $file (@ARGV) {
  open my $in, '<:raw', $file or die "$file: $!\n";
  my $text = do { local $/; <$in> };
  close $in;
  if ($text =~ s{// WORDFILTER-START\r?\n.*?// WORDFILTER-END\r?\n}{$block}s) {
    print "$file: filter updated\n";
  } elsif (defined $before && $text =~ s{(^(?:$before))}{$block$1}m) {
    print "$file: filter inserted\n";
  } else {
    die "$file: no WORDFILTER markers" . (defined $before ? " and nothing matches $before" : "") . "\n";
  }
  open my $out, '>:raw', $file or die "$file: $!\n";
  print $out $text;
  close $out;
}
