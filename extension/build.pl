#!/usr/bin/perl
# Packs the extension's front end for Twitch (Files tab > Upload).
#   perl extension/build.pl https://multiworld-votes.<you>.workers.dev
# Writes frontend/config.js with the vote server's address, then
# extension/multiworld-vote-frontend.zip with the front-end files at the zip's root.
use strict;
use warnings;
use FindBin;
use IO::Compress::Zip qw(zip $ZipError);

my $server = shift // die "Usage: perl build.pl <vote server address>\n";
$server =~ s{/+$}{};
$server =~ m{^https://[\w.-]+$} or die "The address should look like https://name.account.workers.dev\n";

my $dir = "$FindBin::Bin/frontend";
open my $fh, '>:raw', "$dir/config.js" or die "config.js: $!\n";
print $fh "// Address of the vote server (the Cloudflare Worker). build.pl writes this file.\n";
print $fh "window.MW_SERVER = \"$server\";\n";
close $fh;

my @files = qw(overlay.html component.html overlay.css overlay.js config.js config.html);
-f "$dir/$_" or die "Missing frontend/$_\n" for @files;
my $out = "$FindBin::Bin/multiworld-vote-frontend.zip";
unlink $out;
zip [map { "$dir/$_" } @files] => $out, FilterName => sub { s{.*/}{} }
    or die "zip failed: $ZipError\n";
print "Wrote $out (server $server)\n";
